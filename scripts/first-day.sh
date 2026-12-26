#!/bin/bash
# first-day.sh FOLDER: takes the released app and opens it as README.md tells a person to, and leaves pictures of the screen in FOLDER. Only for
# the Macs of GitHub (.github/workflows/first-day.yml), which are thrown away afterwards: it writes into /Applications and opens windows.
set -euo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "Only on a Mac that nobody uses."; exit 1; }
seen=${1:?}
app=/Applications/Gorynych.app
data="$HOME/Library/Application Support/Gorynych"
mkdir -p "$seen"

say() { echo "$*" | tee -a "$seen/said.txt"; }
picture() { screencapture -x "$seen/$1.png" || say "no picture $1"; }
# The one port of 127.0.0.1 and ::1, and none for anybody else.
ports() { lsof -nP -a -c Gorynych -iTCP -sTCP:LISTEN 2>/dev/null | awk 'NR > 1 { print $9 }' | sort -u; }
opened() {
  for _ in $(seq 60); do [ -n "$(ports)" ] && return 0; sleep 1; done
  return 1
}
# As when the power goes, and it has to stand that too.
closed() {
  pkill -TERM -x Gorynych || true
  for _ in $(seq 30); do pgrep -xq Gorynych || return 0; sleep 1; done
  say "It did not close within 30 seconds."; return 1
}

say "macOS $(sw_vers -productVersion), $(uname -m)"
cd "$(mktemp -d)"
curl -fsSL -o Gorynych-macOS.zip https://github.com/LUTIISS/Gorynych/releases/latest/download/Gorynych-macOS.zip
ditto -xk Gorynych-macOS.zip .
# A browser marks what it has fetched, and then macOS asks Apple about it.
xattr -w -r com.apple.quarantine "0081;$(printf %x "$(date +%s)");Safari;" Gorynych.app
mv Gorynych.app /Applications/
say "Gorynych $(plutil -extract CFBundleShortVersionString raw -o - "$app/Contents/Info.plist")"
codesign --verify --deep --strict "$app" && say "The signature holds."

# What README.md says, word for word.
grep -qF "xattr -cr /Applications/Gorynych.app" "$GITHUB_WORKSPACE/README.md"
xattr -cr /Applications/Gorynych.app
open "$app"
opened || { picture not-open; say "It does not open."; exit 1; }
say "It listens at: $(ports | tr '\n' ' ')"
if ports | grep -vqE '^(127\.0\.0\.1|\[::1\]):[0-9]+$'; then say "Somebody else can reach it."; exit 1; fi
sleep 12
picture 1-nobody-is-installed

# Two of the three come, as their makers tell people to install them. Nobody signs in.
npm install -g @anthropic-ai/claude-code @openai/codex > /dev/null
closed
open "$app"
opened
sleep 15
picture 2-two-are-installed
[ -s "$data/gorynych.db" ] && say "The chats have a place."

# In a window that nobody sees, whether the page is drawn at all. With data of its own.
closed
GORYNYCH_DATA="$(mktemp -d)" "$app/Contents/MacOS/Gorynych" --check | tee -a "$seen/said.txt"
