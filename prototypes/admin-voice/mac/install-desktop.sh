#!/bin/sh
set -eu
cd "$(dirname "$0")"
suite="${MEXISUITE_IOS:-../../../../mexi-cuts-editor/apps/ios/MexicutsCompanion}"
app="${JARVIS_BUILD_APP:-$HOME/Applications/Jarvis.app}"
mkdir -p "$app/Contents/Resources"
cp "$suite/AssistantOrb.js" "$suite/StudioTheme.css" "$suite/Assets.xcassets/SuiteMark.imageset/mark.png" "$app/Contents/Resources/"
mkdir -p "$app/Contents/MacOS" "$HOME/Library/LaunchAgents"
build=$(mktemp -d)
trap 'rm -f "$build/main.swift"; rmdir "$build"' EXIT
cp Desktop.swift "$build/main.swift"
swiftc -D JARVIS_DESKTOP -target "$(uname -m)-apple-macos14.0" "$build/main.swift" Voice.swift JarvisApple.swift MexiSuite.swift "$suite/Shop.swift" "$suite/Inbox.swift" -o "$app/Contents/MacOS/Jarvis"
cat >"$app/Contents/Info.plist" <<'PLIST'
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>Jarvis</string><key>CFBundleName</key><string>Jarvis</string>
<key>CFBundleIdentifier</key><string>au.mexicuts.jarvis.desktop</string><key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/><key>CFBundleVersion</key><string>2</string>
<key>NSCalendarsFullAccessUsageDescription</key><string>Show upcoming events when you ask Jarvis about your schedule.</string>
<key>NSRemindersFullAccessUsageDescription</key><string>Include due reminders when you ask Jarvis what to do next.</string>
<key>NSMicrophoneUsageDescription</key><string>Listen when you start a Jarvis conversation.</string>
</dict></plist>
PLIST
codesign --force --sign - "$app"
codesign --verify --strict "$app"
if [ -n "${JARVIS_BUILD_APP:-}" ]; then exit 0; fi
file="$HOME/Library/LaunchAgents/au.mexicuts.jarvis.desktop.plist"
python3 - "$app" "$file" <<'PY'
import plistlib,sys
with open(sys.argv[2],"wb") as f:
    plistlib.dump(dict(Label="au.mexicuts.jarvis.desktop",ProgramArguments=["/usr/bin/open","-g",sys.argv[1]],RunAtLoad=True),f)
PY
launchctl bootout "gui/$(id -u)/au.mexicuts.jarvis.desktop" 2>/dev/null || true
launchctl bootstrap "gui/$(id -u)" "$file"
