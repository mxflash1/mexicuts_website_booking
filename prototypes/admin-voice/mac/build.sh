#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="$HOME/.local/share/mexicuts-voice/Jarvis Apple.app"
mkdir -p "$app/Contents/MacOS"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>au.mexicuts.jarvis.apple</string>
<key>CFBundleExecutable</key><string>JarvisApple</string>
<key>CFBundleName</key><string>Jarvis Apple</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSUIElement</key><true/>
<key>NSCalendarsFullAccessUsageDescription</key><string>Jarvis reads your schedule for briefings and creates events you confirm.</string>
<key>NSRemindersFullAccessUsageDescription</key><string>Jarvis reads your reminders and saves or completes the ones you confirm.</string>
</dict></plist>
PLIST
swiftc -parse-as-library -target "$(uname -m)-apple-macos14.0" JarvisApple.swift -o "$app/Contents/MacOS/JarvisApple"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
