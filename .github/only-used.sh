#!/bin/bash
# How much of what was compiled in earlier builds this one could use again, and how much room one whole build needs. What it did not ask for goes, because GitHub keeps ten
# gigabytes for all builds together. sccache gives each file the time at which it was asked for or made, so whatever is older than the build was of no use to it.
# Usage: only-used.sh <a file that was made right before the build>
set -eo pipefail
[ -f "$1" ] && [ -d "$SCCACHE_DIR" ] || { echo 'Usage: only-used.sh <file>, with SCCACHE_DIR set'; exit 2; }
"$HOME/.mozbuild/sccache/sccache" --show-stats || echo 'It does not say how much that was'
room() { du -sk "$SCCACHE_DIR" | awk '{ printf "%.2f GB\n", $1 / 1048576 }'; }
echo "With what is from before: $(room)"
find "$SCCACHE_DIR" -type f ! -newer "$1" -delete
echo "This build alone: $(room)"
df -h /
