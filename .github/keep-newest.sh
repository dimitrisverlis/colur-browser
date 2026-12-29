#!/bin/bash
# Of everything that GitHub keeps for the builds and whose name begins like this, only the newest stays. Usage: keep-newest.sh <beginning of the name>
set -eo pipefail
gh cache list --key "$1" --limit 100 --sort created_at --order desc --json id,key,sizeInBytes --jq '.[] | "\(.id) \(.key) \(.sizeInBytes / 1048576 | floor) MB"' | {
  read -r newest || { echo "There is nothing yet"; exit 0; }
  echo "Stays: $newest"
  while read -r id rest; do
    echo "Goes: $id $rest"
    gh cache delete "$id" || true
  done
}
