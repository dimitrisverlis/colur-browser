#!/bin/bash
# Makes a computer of GitHub ready to build the browser: room on the disk, enough memory, Rust in Mozilla's version, and a screen for the tests.
# Usage: bash .github/prepare.sh quick|release
set -euo pipefail
kind=$1

if [ "$(uname)" = Linux ]; then
  # None of this belongs to us, and a build needs about 40 gigabytes.
  sudo rm -rf /usr/share/dotnet /usr/local/lib/android /opt/ghc /usr/local/.ghcup /opt/hostedtoolcache/CodeQL /usr/share/swift
  sudo apt-get update -qq
  # libavcodec decodes films in the form that most sites send. People with Ubuntu have it from their first film on. The last one makes pictures of the screen.
  sudo apt-get install -y -qq --no-install-recommends xvfb openbox dbus-x11 m4 zstd language-pack-el-base libavcodec60 imagemagick pulseaudio > /dev/null
  # There is no sound card, and without one every film with sound stands still. This one is heard by nobody.
  pulseaudio --start --exit-idle-time=-1
  # Ubuntu keeps programs that it does not know from building the walls around web pages.
  sudo sysctl -q -w kernel.apparmor_restrict_unprivileged_userns=0
  if [ "$kind" = release ]; then
    # Many compilers at once need more than the 16 gigabytes that are there.
    sudo systemctl stop systemd-oomd || true
    sudo swapoff -a || true
    sudo rm -f /swapfile /mnt/swapfile
    sudo fallocate -l 16G /swapfile-build
    sudo chmod 600 /swapfile-build
    sudo mkswap /swapfile-build > /dev/null
    sudo swapon /swapfile-build
  fi
  free -h
else
  sudo rm -rf /Library/Developer/CoreSimulator /Library/Android ~/Library/Android || true
  sw_vers
  # Dates and paper as in Greece, and words in English, as on the computers on which the tests are written.
  defaults write -g AppleLocale -string el_GR
  # GitHub has turned some of a Mac's look off, and its screen is smaller than a window of ours. Whatever of this does not work is no loss.
  defaults write com.apple.universalaccess reduceTransparency -bool false || true
  if [ "$kind" = quick ]; then
    HOMEBREW_NO_AUTO_UPDATE=1 brew install --quiet displayplacer > /dev/null 2>&1 || true
    displayplacer list | grep -E "^  mode|Persistent screen id" | head -40 || true
    screen=$(displayplacer list | sed -n 's/^Persistent screen id: //p' | head -1)
    for shape in 1920x1200 1920x1080 1680x1050 1600x1200 1440x900; do displayplacer "id:$screen res:$shape" 2>/dev/null && break; done || true
    system_profiler SPDisplaysDataType | grep -i resolution || true
  fi
  # Apple's own files for programmers stay on Apple's computers, so the build takes those that are here and does not fetch any.
  [ "$kind" = quick ] || echo "MACOS_SDK_DIR=$(xcrun --sdk macosx --show-sdk-path)" >> "$GITHUB_ENV"
  xcrun --sdk macosx --show-sdk-version
fi
df -h /

# For our own program for passwords (keys/), and in a full build for the engine too.
rust=$(node -p 'JSON.parse(require("fs").readFileSync("engine.lock", "utf8")).rust')
rustup toolchain install "$rust" --profile minimal
[ "$(uname)" != Linux ] || rustup target add x86_64-unknown-linux-musl --toolchain "$rust"
echo "RUST=$rust" >> "$GITHUB_ENV"
if [ "$kind" = release ]; then
  [ -z "${BUILD_TARGET:-}" ] || rustup target add "$BUILD_TARGET" --toolchain "$rust"
  mkdir -p ~/compiled
  echo "SCCACHE_DIR=$HOME/compiled" >> "$GITHUB_ENV"
fi
