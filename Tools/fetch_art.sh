#!/usr/bin/env bash
# Downloads exported Figma art into the Unity project.
# Input lines: <relative/path/name> <url>
set -u
ROOT="$(cd "$(dirname "$0")/.." && pwd)/Assets/_Project/Resources/Art"
fail=0
while read -r name url; do
  [ -z "${name:-}" ] && continue
  out="$ROOT/$name.png"
  mkdir -p "$(dirname "$out")"
  if ! curl -sfL -o "$out" "$url"; then echo "FAILED $name"; fail=1; fi
done
exit $fail
