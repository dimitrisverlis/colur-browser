#!/bin/bash
# Of everything that GitHub keeps for the builds and whose name begins like this, only the newest stays, or as many as it says. Usage: keep-newest.sh <beginning of the name> [how many]
set -eo pipefail
stay=${2:-1}
gh cache list --key "$1" --limit 100 --sort created_at --order desc --json id,key,sizeInBytes --jq '.[] | "\(.id) \(.key) \(.sizeInBytes / 1048576 | floor) MB"' | {
  while read -r id rest; do
    if [ "$stay" -gt 0 ]; then
      stay=$((stay - 1))
      echo "Stays: $id $rest"
    else
      echo "Goes: $id $rest"
      gh cache delete "$id" || true
    fi
  done
}
