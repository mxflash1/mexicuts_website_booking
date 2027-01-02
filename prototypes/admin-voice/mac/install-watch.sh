#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
root="$HOME/.local/share/mexicuts-voice"
test -f "$root/app/personal/notify.mjs"
install -m 600 personal/suite-watch.mjs "$root/app/personal/suite-watch.mjs"
label=au.mexicuts.suite-watch
plist="$HOME/Library/LaunchAgents/$label.plist"
python3 - "$plist" "$label" "$(command -v node)" "$root" <<'PY'
import plistlib,sys,pathlib
file,label,node,root=sys.argv[1:]
pathlib.Path(file).write_bytes(plistlib.dumps(dict(Label=label,ProgramArguments=[node,root+"/app/personal/suite-watch.mjs"],StartInterval=60,RunAtLoad=True,StandardErrorPath=root+"/watch-error.log")))
PY
plutil -lint "$plist"
launchctl bootout "gui/$(id -u)/$label" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$plist"
