#!/bin/bash
# film.sh FOLDER [ru]: the companion on a real desktop of macOS, as a film for README.md and the landing page. Only on a Mac of GitHub
# (.github/workflows/desktop.yml), which nobody sits at and which is thrown away afterwards: it changes the display, the Dock and the clock, and
# moves the pointer. The app is the released one, the agents only pretend, and nobody signs in anywhere.
#
# display.m makes a display as sharp as that of a MacBook, claude.ts plays Claude Code, stage.ts directs with hand.swift, and shop/ is what Safari
# shows. Everything that has gone on lies in FOLDER, also when no film has come of it. With `ru` macOS, the app and the shop speak Russian.
set -uo pipefail
[ "${GITHUB_ACTIONS:-}" = true ] || { echo "Only on a Mac that nobody uses."; exit 1; }
mkdir -p "${1:?}"
out=$(cd "$1" && pwd)
here=$(cd "$(dirname "$0")" && pwd)
repo=$(cd "$here/../.." && pwd)
work=$(mktemp -d)
language=${2:-en}
exec > >(tee "$out/said.txt") 2>&1

step() { echo "== $(date +%H:%M:%S) $*"; }
picture() { screencapture -x -D 1 "$out/$1.png" || echo "no picture $1"; }

step "what this Mac is"
sw_vers | tr '\n' ' '; echo; sysctl -n machdep.cpu.brand_string hw.ncpu hw.memsize | tr '\n' ' '; echo
echo "node $(node --version), $(swift --version 2>/dev/null | head -1), $(cargo --version)"
for name in reduceTransparency reduceMotion; do echo "$name: $(defaults read com.apple.universalaccess $name 2>&1 | tail -1)"; done

step "everything that has to be built or fetched, at once"
(cd "$repo" && cargo build --quiet -p gorynych -p gorynych-stand-in && echo "built the service") & service=$!
(swiftc -O "$here/hand.swift" -o "$work/hand" && echo "built the hand") & hand=$!
(swiftc -O "$here/camera.swift" -o "$work/camera" && echo "built the camera") & camera=$!
(clang -fobjc-arc -framework AppKit "$here/display.m" -o "$work/display" && echo "built the display") & display=$!
(cd "$work" && curl -fsSL -o app.zip https://github.com/LUTIISS/Gorynych/releases/latest/download/Gorynych-macOS.zip && ditto -xk app.zip . \
  && mv Gorynych.app /Applications/ && echo "fetched Gorynych $(plutil -extract CFBundleShortVersionString raw -o - /Applications/Gorynych.app/Contents/Info.plist)") & app=$!
for one in $hand $display $app $service; do wait $one || { step "that has failed"; exit 1; }; done
wait $camera || echo "no other camera"
built="${CARGO_TARGET_DIR:-$repo/target}/debug"

step "the display"
"$work/display" 1280 800 > "$out/display.txt" & screen=$!
for _ in $(seq 40); do grep -q "^ready\|^no display" "$out/display.txt" && break; sleep 0.5; done
if ! grep -q "^ready" "$out/display.txt"; then
  "$work/display" 1600 900 plain >> "$out/display.txt"
fi
cat "$out/display.txt"
system_profiler SPDisplaysDataType | sed -n '/Displays:/,$p'

step "how it looks"
caffeinate -d -u -t 1500 &
for name in reduceTransparency reduceMotion; do defaults write com.apple.universalaccess $name -bool false; done
defaults write -g AppleShowScrollBars -string WhenScrolling
defaults write com.apple.dock persistent-apps -array
# In /Applications there is only an alias of Safari, and the Dock says so with an arrow.
for one in /System/Cryptexes/App/System/Applications/Safari.app /System/Applications/{Mail,Notes,Calendar,Music}.app /System/Applications/Utilities/Terminal.app /Applications/Gorynych.app; do
  defaults write com.apple.dock persistent-apps -array-add "<dict><key>tile-data</key><dict><key>file-data</key><dict><key>_CFURLString</key><string>file://$one/</string><key>_CFURLStringType</key><integer>15</integer></dict></dict></dict>"
done
defaults write com.apple.dock persistent-others -array
defaults write com.apple.dock show-recents -bool false
defaults write com.apple.dock magnification -bool false
defaults write com.apple.dock tilesize -int 50
if [ "$language" = ru ]; then
  defaults write -g AppleLanguages -array ru en
  defaults write -g AppleLocale -string ru_RU
  killall Finder SystemUIServer ControlCenter
fi
killall Dock
# The same day and hour as in every other picture of Gorynych. macOS must not put it right meanwhile, and at the end it is put right by us.
lived() { python3 -c 'import time; print(int(time.monotonic()))'; }
real=$(($(date +%s) - $(lived)))
sudo systemsetup -setusingnetworktime off > /dev/null 2>&1
sudo date 122414372026.30 > /dev/null
trap 'sudo date -f %s "$((real + $(lived)))" > /dev/null; sudo systemsetup -setusingnetworktime on > /dev/null 2>&1' EXIT
sleep 4
picture 1-desktop

step "the shop, and those who only pretend"
export SHOP="$HOME/Projects/shop"
mkdir -p "$SHOP" "$HOME/Projects/origin" "$work/programs" "$work/home/codex" "$work/home/agy"
cp -R "$here"/shop/ "$SHOP/"
touch "$work/home/codex/signed-in" "$work/home/agy/signed-in"
git init -q --bare "$HOME/Projects/origin/shop.git"
(cd "$SHOP" && git init -q -b main && git config user.name you && git config user.email you@example.com && git add . && git commit -qm "the shop" \
  && git remote add origin "$HOME/Projects/origin/shop.git" && git push -q -u origin main && git switch -q -c guest-cart)
printf '#!/bin/sh\nexec "%s" "%s/claude.ts" "$@"\n' "$(command -v node)" "$here" > "$work/programs/claude"
chmod +x "$work/programs/claude"
for one in codex agy gh; do cp "$built/stand-in" "$work/programs/$one"; done
ln -s /usr/bin/git "$work/programs/git"
python3 -m http.server 8080 --bind 127.0.0.1 --directory "$SHOP" > "$out/shop.txt" 2>&1 & shop=$!

step "Gorynych, as the Finder opens it"
export GORYNYCH_DATA="$work/data" GORYNYCH_PROGRAMS="$work/programs" STAND_IN_HOME="$work/home" GORYNYCH_LANGUAGE=$language FILM_LANGUAGE=$language
export GORYNYCH_UPDATES="$work/nothing" GORYNYCH_RELEASES=http://127.0.0.1:9/nothing
given=()
for name in GORYNYCH_DATA GORYNYCH_PROGRAMS STAND_IN_HOME GORYNYCH_LANGUAGE GORYNYCH_UPDATES GORYNYCH_RELEASES; do given+=(--env "$name=${!name}"); done
open "${given[@]}" --stdout "$out/app.txt" --stderr "$out/app.txt" /Applications/Gorynych.app
for _ in $(seq 60); do lsof -nP -a -c Gorynych -iTCP -sTCP:LISTEN > /dev/null 2>&1 && break; sleep 0.5; done

step "the film"
HAND="$work/hand" CAMERA="$work/camera" DISPLAY_PID=$screen GORYNYCH="$built/gorynych" node "$here/stage.ts" "$out"
ended=$?

step "what is left"
cp -R "$GORYNYCH_DATA/logs" "$out/logs" 2>/dev/null
osascript -e 'quit app "Gorynych"' > /dev/null 2>&1
kill $shop $screen 2>/dev/null
ls -la "$out"
exit $ended
