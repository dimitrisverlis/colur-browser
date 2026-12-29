#!/usr/bin/env bash
# Installs the finished package for Debian on systems on which nothing was installed before, opens a page there as somebody who is not the administrator, and
# removes it again. Usage: bash .github/clean.sh <package> [systems…]
set -euo pipefail
package=$(realpath "$1")
shift
systems=("$@")
[ $# -gt 0 ] || systems=(ubuntu:22.04 ubuntu:24.04 ubuntu:26.04 debian:12 debian:13)
engine=$(command -v docker || command -v podman)
out=$(mktemp -d)

try() {
  "$engine" run --rm --volume "$package:/package.deb:ro" "$1" bash -euc '
    export DEBIAN_FRONTEND=noninteractive
    apt-get update -qq
    # Without what is only recommended: it has to open with what it says that it needs.
    apt-get install -y -qq --no-install-recommends /package.deb > /tmp/install.txt 2>&1 || { tail -20 /tmp/install.txt; exit 1; }
    name=$(dpkg-deb --field /package.deb Package)
    useradd --create-home somebody
    as() { runuser -u somebody -- env HOME=/home/somebody "$@"; }
    as mkdir -p /home/somebody/mozilla /home/somebody/.mozilla/native-messaging-hosts
    as "$name" --version
    as timeout 150 "$name" --headless --window-size 1200,800 --screenshot /tmp/page.png "data:text/html,<body style=background:teal><h1>It opens</h1>" > /tmp/said.txt 2>&1 || { tail -20 /tmp/said.txt; exit 1; }
    [ "$(stat -c %s /tmp/page.png)" -gt 3000 ] || { echo "There is no picture of the page"; tail -20 /tmp/said.txt; exit 1; }
    # What they have there lies in one place, whatever other programs have put beside it.
    [ -s "/home/somebody/.config/$name/$name/profiles.ini" ] || { echo "Their data lies elsewhere:"; find /home/somebody -name profiles.ini; exit 1; }
    readlink -f /usr/bin/x-www-browser
    apt-get remove -y -qq "$name" > /dev/null 2>&1
    left=$(ls -d "/usr/lib/$name" "/usr/bin/$name" "/usr/share/applications/$name.desktop" "/etc/apparmor.d/$name" 2>/dev/null || true)
    [ -z "$left" ] || { echo "Still there: $left"; exit 1; }
    echo "installed, opened a page, removed"'
}

for system in "${systems[@]}"; do
  (try "$system" > "$out/${system//:/-}.txt" 2>&1 && touch "$out/${system//:/-}.good") &
done
wait
for system in "${systems[@]}"; do
  echo "== $system"
  tail -25 "$out/${system//:/-}.txt"
done
[ "$(ls "$out"/*.good 2>/dev/null | wc -l)" = "${#systems[@]}" ]
