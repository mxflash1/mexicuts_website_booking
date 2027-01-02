"""Build and restore-check a private local source snapshot, excluding account data."""
import argparse, hashlib, json, os, subprocess, tempfile, zipfile
from pathlib import Path
os.umask(0o077)
base=Path(__file__).resolve().parent
parser=argparse.ArgumentParser()
parser.add_argument('--editor',type=Path,default=base.parents[2]/"mexi-cuts-editor")
parser.add_argument('--output',type=Path,default=Path.home()/".local/share/mexicuts-voice/backups")
parser.add_argument('--strict',action="store_true",help="Fail if any input differs from HEAD")
args=parser.parse_args()
sources={"booking": (base.parents[1],["prototypes/admin-voice/*","prototypes/admin-voice/personal/*","prototypes/admin-voice/mac/*","public/js/admin*.js","public/admin_mxcts2010.html","public/admin.webmanifest","public/css/admin*.css"]),
 "editor":(args.editor.resolve(),["apps/ios/**/*","apps/web/src/*","apps/web/test/*","apps/web/public/*","apps/web/public/icons/*","apps/web/package.json","package.json","pnpm-workspace.yaml"])}
allowed={".swift",".js",".cjs",".mjs",".md",".schema",".css",".html",".json",".plist",".pbxproj",".xcworkspacedata",".entitlements",".png",".webmanifest",".py",".sh",".yaml",".xcscheme"}
def git(root,*words):return subprocess.check_output(["git","-C",str(root),*words])
def digest(data):return hashlib.sha256(data).hexdigest()
args.output.mkdir(parents=True,exist_ok=True,mode=0o700)
dest=Path(tempfile.mkdtemp(dir=args.output,prefix="suite-"))
manifest={}
with zipfile.ZipFile(dest/"source.zip","w",zipfile.ZIP_DEFLATED) as bundle:
 for tag,(root,globs) in sources.items():
  head=git(root,"rev-parse","HEAD").decode().strip()
  files={};changed=[];absent=[]
  tracked=set(git(root,"ls-files","-z").decode().split("\0"))
  dirty=set(git(root,"diff","--name-only","-z","HEAD").decode().split("\0"))
  for path in sorted({f for glob in globs for f in root.glob(glob)}):
   rel=path.relative_to(root)
   if path.suffix not in allowed or not path.is_file() or path.is_symlink():continue
   if any(x.startswith(".") or x in {"node_modules","xcuserdata","build","DerivedData","__pycache__"} for x in rel.parts):continue
   if path.name in {"GoogleService-Info.plist","iphone.json","state.json","social-inbox.json","t3-assistant.json"}:continue
   data=path.read_bytes()
   if any(line.startswith((b'-----BEGIN PRIVATE KEY-----', b'-----BEGIN RSA PRIVATE KEY-----')) for line in data.splitlines()):raise ValueError("Private key in "+str(rel))
   files[str(rel)]=digest(data)
   if str(rel) not in tracked:absent.append(str(rel))
   elif str(rel) in dirty:changed.append(str(rel))
   bundle.writestr(tag+"/"+str(rel),data)
  if not files:raise ValueError(tag+" missing")
  manifest[tag]={"head":head,"files":files,"modified":changed,"untracked":absent}
  print(tag,len(files),"files,",len(changed),"modified,",len(absent),"untracked")
(dest/"manifest.json").write_text(json.dumps(manifest,indent=2))
with tempfile.TemporaryDirectory(dir=dest) as restore, zipfile.ZipFile(dest/"source.zip") as bundle:
 bundle.extractall(restore)
 for tag,project in manifest.items():
  for file,sha in project["files"].items():
   if digest((Path(restore)/tag/file).read_bytes())!=sha:raise ValueError(file)
 for f in ["booking/prototypes/admin-voice/server.mjs","booking/prototypes/admin-voice/personal/business.mjs","editor/apps/web/src/studio.mjs"]:
  subprocess.run(["node","--check",str(Path(restore)/f)],check=True)
print("Verified",dest)
if args.strict and any(m["untracked"] or m["modified"] for m in manifest.values()):raise SystemExit("Git coverage incomplete")
