#!/bin/bash
# behaves.sh APP FOLDER [WHAT [LANGUAGE]]: opens the app that was just built on a real desktop and looks how it behaves there (behaves.ts), or how an
# iPhone gets to know that Mac (iphone.ts). Only on a Mac of GitHub (.github/workflows), which nobody sits at: it moves the pointer, changes the Dock
# and lets the app crash. What has gone on lies in FOLDER.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "Only on a Mac that nobody uses."; exit 1; }
app=$(cd "${1:?}" && pwd); mkdir -p "${2:?}"
out=$(cd "$2" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
work=$(mktemp -d)
built="${CARGO_TARGET_DIR:-$repo/target}/debug"

cargo build --quiet -p gorynych -p gorynych-stand-in && swiftc -O "$here/hand.swift" -o "$work/hand" || exit 1
ditto "$app" /Applications/Gorynych.app
caffeinate -d -u -t 900 &
# The agents only pretend, and nobody is signed in anywhere. The data lie where they lie for everybody: only so somebody stays beside the app.
mkdir -p "$work/programs" "$work/home/codex" "$work/home/agy"
touch "$work/home/codex/signed-in" "$work/home/agy/signed-in"
for one in claude codex agy gh; do cp "$built/stand-in" "$work/programs/$one"; done
# With programs that only pretend the app looks for its helpers among them as well.
cp "$app"/Contents/Helpers/* "$work/programs/"
export GORYNYCH_PROGRAMS="$work/programs" STAND_IN_HOME="$work/home" GORYNYCH_LANGUAGE="${4:-en}" GORYNYCH_UPDATES="$work/nothing" GORYNYCH_RELEASES=http://127.0.0.1:9/nothing
given=()
for name in GORYNYCH_PROGRAMS STAND_IN_HOME GORYNYCH_LANGUAGE GORYNYCH_UPDATES GORYNYCH_RELEASES; do given+=(--env "$name=${!name}"); done
open "${given[@]}" --stdout "$out/app.txt" --stderr "$out/app.txt" /Applications/Gorynych.app
for _ in $(seq 60); do lsof -nP -a -c Gorynych -iTCP -sTCP:LISTEN > /dev/null 2>&1 && break; sleep 0.5; done

HAND="$work/hand" GORYNYCH="$built/gorynych" node "$here/${3:-behaves}.ts" "$out"
ended=$?
cp -R "$HOME/Library/Logs/Gorynych" "$out/logs" 2>/dev/null
cat "$out"/logs/*.log 2>/dev/null | tail -40
exit $ended
