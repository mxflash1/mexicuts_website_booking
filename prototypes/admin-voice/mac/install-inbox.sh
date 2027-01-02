#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="$HOME/Applications/Jarvis Inbox.app"
mkdir -p "$app/Contents/MacOS"
cat > "$app/Contents/Info.plist" <<'PLIST'
<?xml version="1.0" encoding="UTF-8"?>
<plist version="1.0"><dict>
<key>CFBundleIdentifier</key><string>au.mexicuts.jarvis.inbox</string>
<key>CFBundleExecutable</key><string>JarvisInbox</string>
<key>CFBundleName</key><string>Jarvis Inbox</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleVersion</key><string>1</string>
<key>NSAppleEventsUsageDescription</key><string>Check your iMessage account and send only messages you confirm in Jarvis.</string>
</dict></plist>
PLIST
mkdir -p "$app/Contents/Resources"
cp Social.js InstagramPost.js "$app/Contents/Resources/"
swiftc -target "$(uname -m)-apple-macos14.0" Inbox.swift -o "$app/Contents/MacOS/JarvisInbox"
codesign --force --sign - "$app"
codesign --verify --strict "$app"
