"""Fixed SSH entrypoint. Payloads are data, never shell arguments."""
import json, pathlib, shutil, subprocess, sys, uuid, time
home = pathlib.Path.home()
folder = home / "Library/Application Support/JarvisAir" / str(uuid.uuid4())
folder.mkdir(mode=0o700, parents=True)
try:
    request=json.loads(sys.stdin.buffer.read(32768))
    if request.get("op") in {"openItem","willow","inspect","read","write","append","task","apple","files","shortcut","shortcuts","folder","locate","reveal","website"}:
        from workstation import workstation
        try:
            print(json.dumps(workstation(request)))
        except (OSError, ValueError, subprocess.SubprocessError) as err:
            print(json.dumps({"error": str(err) if type(err) == ValueError else "Mac access unavailable. Check the path and macOS permissions or use a Mac task."}))
        sys.exit()
    (folder / "request.json").write_text(json.dumps(request))
    subprocess.run(["/usr/bin/open","-n","-g",str(home/"Applications/Jarvis Air.app"),"--args",folder.name],check=True,timeout=15)
    for _ in range(300):
        if (folder/"reply.json").is_file():
            print((folder/"reply.json").read_text())
            break
        time.sleep(.05)
    else:
        raise TimeoutError("Air did not answer")
finally:
    shutil.rmtree(folder,ignore_errors=True)
