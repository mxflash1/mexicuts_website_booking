#!/bin/sh
set -eu
cd "$(dirname "$0")/.."
umask 077
base="$HOME/.local/share/jarvis"
label=au.jarvis.personal-agent
domain="gui/$(id -u)"
mkdir -p "$base/app/personal" "$HOME/Library/LaunchAgents"
chmod 700 "$base"
cp model.mjs helper.mjs "$base/app/"
for file in jobs.mjs reel-review.mjs studio.mjs production.mjs agent-service.mjs agent-client.mjs agent.mjs brain.mjs build.mjs deliveries.mjs knowledge.mjs projects.mjs review-cut.py work-intent.js; do
  cp "personal/$file" "$base/app/personal/"
done
echo '{"type":"module","private":true}' > "$base/app/package.json"
plist="$HOME/Library/LaunchAgents/$label.plist"
python3 - "$label" "$base" "$plist" "$(command -v node)" "$(command -v codex)" <<'PY'
import plistlib, sys, os
label,base,path,node,codex=sys.argv[1:]
with open(path,'wb') as f:
    plistlib.dump(dict(Label=label,ProgramArguments=[node,base+'/app/personal/agent-service.mjs'],
        EnvironmentVariables={'JARVIS_WEEKLY_REELS':os.environ.get('JARVIS_WEEKLY_REELS','0'),
        'JARVIS_STUDIO_TRIAL_VERIFIED':os.environ.get('JARVIS_STUDIO_TRIAL_VERIFIED','0'),'PATH':os.path.dirname(node)+':/usr/local/bin:/usr/bin:/bin','MEXICUTS_CODEX_BIN':codex},
        WorkingDirectory=base,RunAtLoad=True,KeepAlive=True,StandardErrorPath=base+'/agent.log'),f)
PY
launchctl bootout "$domain/$label" 2>/dev/null || true
# launchd can retain the previous label briefly after bootout.
attempt=0
until launchctl bootstrap "$domain" "$plist"; do
  attempt=$((attempt + 1))
  [ "$attempt" -lt 5 ] || exit 1
  sleep 1
done
