#!/bin/bash
# Lets the Finder lay out the window that opens with the disk image, and keeps what it writes down about that (window.DS_Store). Only needed again when a size or a place changes
# in scripts/lib/image-window.mjs, or when the program gets another name. On a Mac to which somebody is signed in, after `npm ci`: bash setup/mac/window.sh
set -e
cd "$(dirname "$0")/../.."
read -r name wide high <<< "$(node -e "Promise.all([import('./scripts/lib/brand.mjs'), import('./scripts/lib/image-window.mjs')]).then(([{ brand }, { WIDE, HIGH }]) => console.log(brand.fullName, WIDE, HIGH))")"
work="$(mktemp -d)"
trap 'hdiutil detach -quiet "/Volumes/$name" 2>/dev/null || true; rm -rf "$work"' EXIT
# Only the names count.
mkdir -p "$work/stage/.background" "$work/stage/$name.app"
ln -s /Applications "$work/stage/Applications"
node -e "import('./scripts/lib/image-window.mjs').then(async ({ picture }) => (await import('node:fs')).writeFileSync(process.argv[1], await picture()))" "$work/stage/.background/window.png"
hdiutil create -quiet -volname "$name" -srcfolder "$work/stage" -fs HFS+ -format UDRW "$work/window.dmg"
hdiutil attach -quiet -noautoopen "$work/window.dmg"
# The bar at the top of a window is 28 points high.
osascript <<APPLE
tell application "Finder"
  tell disk "$name"
    open
    delay 1
    set current view of container window to icon view
    set toolbar visible of container window to false
    set statusbar visible of container window to false
    set the bounds of container window to {200, 140, 200 + $wide, 140 + $high + 28}
    set options to the icon view options of container window
    set arrangement of options to not arranged
    set icon size of options to 112
    set text size of options to 13
    set background picture of options to file ".background:window.png"
    set position of item "$name.app" of container window to {176, 176}
    set position of item "Applications" of container window to {484, 176}
    update without registering applications
    delay 3
    close
  end tell
end tell
APPLE
sync
sleep 4
cp "/Volumes/$name/.DS_Store" setup/mac/window.DS_Store
echo "setup/mac/window.DS_Store: $(wc -c < setup/mac/window.DS_Store) bytes"
