"""Run explicit owner requests under the logged-in Mac account."""
from pathlib import Path
import json, time, uuid, urllib.parse
import os, subprocess, tempfile, shlex, stat, hashlib

def document(name, reading=False):
    path = Path(name).expanduser()
    if not path.is_absolute() or path.is_symlink():
        raise ValueError("Name an absolute path to a regular text file.")
    path = path.resolve()
    types = {
        ".txt", ".md", ".csv", ".json", ".html", ".css", ".js", ".ts", ".swift", ".py", ".yaml", ".yml", ".log"
    }
    if reading:
        types.update({".docx",".rtf",".pdf"})
    if any(p.startswith(".") for p in path.parts) or path.suffix.lower() not in types:
        raise ValueError("Use a non-hidden text or source file, or start a Mac task.")
    return path

def content(path):
    if not path.exists():
        return None, "new"
    if not path.is_file() or path.stat().st_size > 1024*1024:
        raise ValueError("Choose a regular file under 1 MB.")
    with path.open("rb") as f:
        raw = f.read(1024*1024+1)
    return raw.decode("utf8"), hashlib.sha256(raw).hexdigest()

FOLDERS = ("Desktop", "Documents", "Downloads", "Pictures", "Movies", "Music")
APP_ROOTS = (Path("/Applications"), Path("/System/Applications"), Path("/System/Applications/Utilities"), Path.home()/"Applications")
DOCUMENTS = set(".pdf .txt .md .csv .json .log .rtf .doc .docx .xls .xlsx .ppt .pptx .pages .numbers .key .png .jpeg .jpg .gif .webp .heic .tiff .mp4 .mov .mp3 .m4a .wav .svg .psd .ai .fig .blend".split())

def browse(req):
    op, label = req["op"], req["value"]
    apps = label == "Applications"
    term = req.get("query","").strip()
    if label not in (*FOLDERS,"Applications","Recent"):
        raise ValueError("Choose a standard folder.")
    roots = APP_ROOTS if apps else tuple(Path.home()/n for n in (FOLDERS if label=="Recent" else [label]))
    if op=="folder":
        subprocess.run(["/usr/bin/open",str(roots[0])],timeout=5,check=True)
        return {"message":"Opened "+label+" in Finder.", "opened":True}
    rows = []
    unavailable = []
    if term.startswith(("/","~/")):
        path = Path(term).expanduser()
        if any(part.startswith(".") for part in path.parts) or path.resolve()!=path or not path.exists():
            raise ValueError("Choose an existing, non-hidden file or folder without symlinks.")
        rows = [path]
    else:
        for root in roots:
            try:
                for path in root.iterdir():
                    if path.name.startswith(".") or path.is_symlink() or term.casefold() not in path.name.casefold():
                        continue
                    if apps and path.suffix.lower()!=".app":
                        continue
                    if label=="Recent" and not path.is_file():
                        continue
                    rows.append(path)
            except OSError:
                unavailable.append(root.name)
        if unavailable and len(unavailable)==len(roots):
            raise ValueError("Cannot access "+", ".join(unavailable)+" on the Air.")
        # Spotlight can locate nested files without walking every project on disk.
        if term and not apps and not any(p.name.casefold()==term.casefold() for p in rows) and not term.startswith("-"):
            try:
                locations = [arg for root in roots for arg in ("-onlyin",str(root))]
                hits = subprocess.check_output(["/usr/bin/mdfind","-0",*locations,"-name",term],timeout=3).decode("utf8").split("\0")
                for hit in hits[:300]:
                    p = Path(hit)
                    if (term.casefold() in p.name.casefold() and any(root in p.parents for root in roots)
                        and not any(part.startswith(".") or part.endswith(".app") for part in p.parts)
                        and p not in rows and p.is_file() and p.resolve()==p):
                        rows.append(p)
            except (OSError,subprocess.SubprocessError,UnicodeError):
                pass
        if apps:
            rows.sort(key=lambda p:p.name.casefold())
        else:
            rows.sort(key=lambda p:p.stat().st_mtime,reverse=True)
    if op in ("openItem","reveal"):
        exact = [p for p in rows if term.casefold() in (p.name.casefold(),p.stem.casefold())]
        if exact:
            rows = exact
        if not rows:
            raise ValueError("No matching item in "+label+".")
        if (len(rows)==1 and (not apps or exact or term.startswith(("/","~/")))) or (not term and not apps):
            path = rows[0]
            app = apps and path.parent in APP_ROOTS and path.suffix.lower()==".app"
            folder = path.is_dir() and not path.suffix
            reveal = op=="reveal" or not (app or folder or (path.is_file() and path.suffix.lower() in DOCUMENTS and not os.access(path,os.X_OK)))
            subprocess.run(["/usr/bin/open"]+(["-R"] if reveal else [])+[str(path)],timeout=5,check=True)
            return {"message":("Revealed " if reveal else "Opened ")+path.name+(" in Finder." if reveal or folder else " on your Mac."),"opened":True}
    prefix = "Choose a match" if op in ("openItem","reveal") else label
    if unavailable:
        prefix += " · unavailable: "+", ".join(unavailable)
    items = [{"name":p.stem if apps else p.name,"path":str(p),"folder":p.parent.name} for p in rows[:100 if apps else 24] if not any(ord(c)<32 for c in str(p))]
    return {"message":prefix+" · "+str(len(rows))+" matches"+(" · showing "+str(len(items)) if len(items)<len(rows) else ""),"items":items,"privateFile":True,"applications":apps}

def workstation(req):
    op = req["op"]
    if op == "willow":
        app = Path.home() / "Applications/Willow Voice.app"
        if app.is_dir():
            requirement = 'anchor apple generic and identifier "com.seewillow.WillowMac" and certificate leaf[subject.OU] = "B9LTMN6KAW"'
            subprocess.run(["/usr/bin/codesign", "--verify", "--strict", "-R=" + requirement, str(app)], check=True, timeout=8)
            return {"message":"Willow Voice is installed in Applications on your MacBook Air. Open it to finish setup."}
        subprocess.run(["/usr/bin/open", "https://willowvoice.com/download"], check=True, timeout=5)
        return {"message":"Opened the official Willow Voice download page on your MacBook Air. Installation is pending."}
    if op == "apple":
        folder=Path.home()/"Library/Application Support/JarvisAir/agenda"
        base=folder/str(uuid.uuid4())
        stage, request, reply = [base.with_suffix(s) for s in (".tmp",".request",".response")]
        try:
            with stage.open("x") as f:
                json.dump(dict(req["value"],created=str(time.time())),f)
            os.replace(stage,request)
            for _ in range(120):
                if reply.is_file():
                    return {"message":"Apple response","result":json.loads(reply.read_text())}
                time.sleep(0.05)
            raise ValueError("Open Jarvis on the Air and check Calendar and Reminders access.")
        finally:
            for file in [stage, request, reply]:
                file.unlink(missing_ok=True)
    if op in ("shortcuts","shortcut"):
        names=subprocess.check_output(["/usr/bin/shortcuts","list"],text=True,timeout=6).splitlines()
        if op=="shortcuts":
            return {"message":"Mac Shortcuts"+chr(10)+chr(10).join(names[:100]) if names else "No Mac shortcuts found.", "names":names[:100]}
        name=req["value"]
        if name not in names or name.startswith("-"):
            raise ValueError("Shortcut unavailable. Ask to list Mac shortcuts.")
        result=subprocess.run(["/usr/bin/shortcuts","run",name],stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,timeout=16)
        if result.returncode:
            raise ValueError("Check Shortcuts on your Mac before retrying.")
        return {"message":"Completed shortcut "+name}
    if op in ("folder","files","locate","reveal","openItem"):
        return browse(req)
    if op=="website":
        url=urllib.parse.urlsplit(req["value"])
        if url.scheme!="https" or not url.hostname or url.username or url.password or "." not in url.hostname:
            raise ValueError("Name a public HTTPS website.")
        subprocess.run(["/usr/bin/open",url.geturl()],timeout=5,check=True)
        return {"message":"Opened "+url.hostname+" on your Mac."}
    if op == "task":
        prompt = req["value"]
        if not 0 < len(prompt) <= 2000 or "\0" in prompt:
            raise ValueError("Invalid Mac task.")
        cli = Path.home()/".local/bin/codex"
        if not os.access(cli, os.X_OK):
            raise ValueError("Install Codex on the Air first.")
        workspace = Path.home()/"Jarvis Tasks"
        workspace.mkdir(mode=0o700, exist_ok=True)
        args = [str(cli), "--no-alt-screen", "--sandbox", "workspace-write", "--ask-for-approval", "on-request", "--cd", str(workspace), "--", prompt]
        with tempfile.NamedTemporaryFile(mode="w", suffix=".command", delete=False) as f:
            f.write('#!/bin/zsh\n/bin/rm -f -- "$0"\nexec '+shlex.join(args)+'\n')
            os.fchmod(f.fileno(), 0o700)
        try:
            subprocess.run(["/usr/bin/open", "-a", "Terminal", f.name], check=True, timeout=8)
        except Exception:
            os.unlink(f.name)
            raise
        return {"message":"Opened a separate Codex session on your Mac. Follow progress and permission requests in Terminal."}
    path = document(req["value"], op=="read")
    if op=="read" and path.suffix.lower() in {".docx",".rtf",".pdf"}:
        if not path.is_file() or path.stat().st_size>20*1024*1024:
            raise ValueError("Choose a document under 20 MB.")
        if path.suffix.lower()==".pdf":
            program=Path(__file__).with_name("readpdf")
            command=[str(program),str(path)]
        else:
            command=["/usr/bin/textutil","-convert","txt","-stdout","-noload",str(path)]
        output=subprocess.check_output(command,timeout=10,stderr=subprocess.DEVNULL).decode("utf8").strip()
        if not output:
            raise ValueError("No readable text. This document may need OCR.")
        return {"message":output[:8000]+("… (first 8,000 characters)" if len(output)>8000 else "")}

    old, revision = content(path)
    if op == "read":
        if old is None:
            raise ValueError("That file doesn’t exist.")
        return {"message": old[:8000] + ("… (first 8,000 characters)" if len(old)>8000 else "") if old else "Empty file."}
    if op == "inspect":
        return {"revision": revision, "message": str(path)}
    if req.get("revision") != revision or op not in ("write", "append"):
        raise ValueError("The file changed. Review it again.")
    data = ((old or "") if op == "append" else "") + req["text"]
    if old is None:
        with path.open("x", encoding="utf8") as f:
            f.write(data)
    else:
        with tempfile.NamedTemporaryFile(dir=path.parent, mode="w",encoding="utf8", delete=False) as f:
            f.write(data)
            os.fchmod(f.fileno(), stat.S_IMODE(path.stat().st_mode) & 0o777)
        try:
            if content(path)[1] != revision:
                raise ValueError("The file changed. Review it again.")
            os.replace(f.name, path)
        finally:
            if os.path.exists(f.name):
                os.unlink(f.name)
    return {"message":"Saved " + str(path)}
