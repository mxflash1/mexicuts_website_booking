#!/bin/sh
set -eu
cd "$(dirname "$0")"
app="$HOME/Applications/Jarvis Air.app"
mkdir -p "$app/Contents/MacOS" "$HOME/Library/Application Support/JarvisAir"
swiftc Air.swift -o "$app/Contents/MacOS/JarvisAir"
cat > "$app/Contents/Info.plist" <<'PLIST'
<plist version="1.0"><dict>
<key>CFBundleExecutable</key><string>JarvisAir</string><key>CFBundleName</key><string>Jarvis Air</string>
<key>CFBundleIdentifier</key><string>au.mexicuts.jarvis.air</string><key>CFBundlePackageType</key><string>APPL</string>
<key>LSUIElement</key><true/><key>CFBundleVersion</key><string>1</string></dict></plist>
PLIST
codesign --force --sign - "$app"
swiftc ReadPDF.swift -o "$HOME/Library/Application Support/JarvisAir/readpdf"
install -m 600 workstation.py "$HOME/Library/Application Support/JarvisAir/workstation.py"
install -m 700 air.py "$HOME/Library/Application Support/JarvisAir/air.py"
