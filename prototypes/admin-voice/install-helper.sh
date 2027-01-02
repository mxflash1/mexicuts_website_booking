#!/bin/sh
set -eu
voice_data="${MEXICUTS_VOICE_DATA:-$HOME/.local/share/mexicuts-voice}"
script_dir="$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)"
mkdir -p "$voice_data/app" "$HOME/Library/LaunchAgents"
for file in server.mjs jarvis.mjs model.mjs actions.mjs auth.mjs helper.mjs tts.mjs tts.py index.html style.css app.js orb.js package.json; do
  cp "$script_dir/$file" "$voice_data/app/$file"
done
mkdir -p "$voice_data/app/personal"
cp "$script_dir"/personal/* "$voice_data/app/personal/"
if [ "$(uname -s)" = Darwin ] && [ "$voice_data" = "$HOME/.local/share/mexicuts-voice" ] && [ ! -x "$voice_data/Jarvis Apple.app/Contents/MacOS/JarvisApple" ]; then
  sh "$script_dir/mac/build.sh"
fi
if [ "$(uname -s)" = Darwin ] && [ ! -x "$HOME/Applications/Jarvis Inbox.app/Contents/MacOS/JarvisInbox" ]; then
  sh "$script_dir/mac/install-inbox.sh"
fi
npm install --prefix "$voice_data/app" --omit=dev --no-audit --no-fund
MEXICUTS_INSTALL_DATA="$voice_data" MEXICUTS_INSTALL_NODE="$(command -v node)" MEXICUTS_INSTALL_CODEX="$(command -v codex)" python3 - <<'PY'
import os, plistlib
from pathlib import Path
folder=Path(os.environ['MEXICUTS_INSTALL_DATA'])
config={'Label':'com.mexicuts.voice-helper','ProgramArguments':[os.environ['MEXICUTS_INSTALL_NODE'],str(folder/'app/server.mjs')],'WorkingDirectory':str(folder/'app'),'EnvironmentVariables':{'PATH':'/usr/local/bin:/usr/bin:/bin','MEXICUTS_CODEX_BIN':os.environ['MEXICUTS_INSTALL_CODEX'],'MEXICUTS_VOICE_DATA':str(folder),'MEXICUTS_TTS_PYTHON':str(folder/'venv/bin/python')},'RunAtLoad':True,'KeepAlive':True,'ThrottleInterval':10,'StandardOutPath':str(folder/'helper.log'),'StandardErrorPath':str(folder/'helper-error.log')}
p=Path.home()/'Library/LaunchAgents/com.mexicuts.voice-helper.plist'
p.write_bytes(plistlib.dumps(config))
PY
launchctl bootout "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.mexicuts.voice-helper.plist" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$HOME/Library/LaunchAgents/com.mexicuts.voice-helper.plist"
printf '%s\n' 'MexiCuts helper installed; it starts at login. Open http://localhost:8796.'
if [ "$(uname -s)" = Darwin ] && [ "$voice_data" = "$HOME/.local/share/mexicuts-voice" ]; then
  sh "$script_dir/mac/install-watch.sh"
fi
