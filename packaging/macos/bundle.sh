#!/bin/zsh
# Builds dist/Gorynych.app, and dist/Gorynych-macOS.zip to pass on. The page and the service are inside the program.
# The programs of the subscriptions are not: the app uses the ones that are installed.
#
# It is signed with the certificate of `certificate.sh`, which says why, and with the hardened runtime, or anybody could load code of his own
# into the app with DYLD_INSERT_LIBRARIES. `gorynych.entitlements` says what the app needs from macOS then. GORYNYCH_OPEN=1 leaves the
# runtime out, for trying something out in a build that is not passed on.
set -euo pipefail
cd "${0:A:h}/../.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}"
export MACOSX_DEPLOYMENT_TARGET=14.0

version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
signing="${GORYNYCH_SIGNING:-$HOME/.config/gorynych-signing}"
app="dist/Gorynych.app"

(cd web && pnpm install --frozen-lockfile && pnpm build)
# A program remembers the paths of what it was built from, for its last words. Whoever builds it is no part of them.
paths=("--remap-path-prefix=$HOME=~" "--remap-path-prefix=$HOME/.cargo/registry/src=crates" "--remap-path-prefix=$PWD=.")
CARGO_ENCODED_RUSTFLAGS="${(pj:\x1f:)paths}" cargo build --release -p gorynych-mac -p gorynych-draw -p gorynych-stay
ear=$(packaging/macos/ear.sh)
tunnel=$(packaging/macos/tunnel.sh)

rm -rf "$app" dist/Gorynych-macOS.zip
mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$app/Contents/Resources"
cp "$CARGO_TARGET_DIR/release/gorynych-mac" "$app/Contents/MacOS/Gorynych"
sed "s/VERSION/$version/" packaging/macos/Info.plist > "$app/Contents/Info.plist"
# The id of an older app whose place this build takes, for whoever has one (apps/mac/src/update.rs).
if [ -n "${GORYNYCH_REPLACES:-}" ]; then
    plutil -insert ReplacesBundleIdentifier -string "$GORYNYCH_REPLACES" "$app/Contents/Info.plist"
fi
cp packaging/macos/icon.icns LICENSE THIRD-PARTY.md web/src/news/sounds/*.wav "$app/Contents/Resources/"
cp "$CARGO_TARGET_DIR/release/gorynych-draw" "$CARGO_TARGET_DIR/release/gorynych-lay" "$CARGO_TARGET_DIR/release/gorynych-stay" "$app/Contents/Helpers/"
cp "$ear/gorynych-ear" "$app/Contents/Helpers/"
cp "$ear"/ggml-silero-*.bin "$app/Contents/Resources/"
cp "$tunnel/gorynych-tunnel" "$app/Contents/Helpers/"
cp "$tunnel/licenses.txt" "$app/Contents/Resources/TUNNEL-LICENSES.txt"
node packaging/licenses.ts > "$app/Contents/Resources/LICENSES.txt"
for language in ru en; do
    mkdir -p "$app/Contents/Resources/$language.lproj"
    cp "packaging/macos/names/$language.strings" "$app/Contents/Resources/$language.lproj/InfoPlist.strings"
    plutil -lint -s "$app/Contents/Resources/$language.lproj/InfoPlist.strings"
done

runtime=(--options runtime)
[ -z "${GORYNYCH_OPEN:-}" ] || runtime=()
sign=(codesign --force "${runtime[@]}" --sign -)
p12=("$signing"/*.p12(N))
if [ ${#p12} -gt 0 ]; then
    # A keychain for the next few seconds only, so that nothing has to be unlocked or trusted by hand.
    keychain="$(mktemp -d)/gorynych.keychain-db"
    secret=$(uuidgen)
    security create-keychain -p "$secret" "$keychain"
    trap 'security delete-keychain "$keychain"' EXIT
    security unlock-keychain -p "$secret" "$keychain"
    # Beside the certificate, or in the keychain of the person (keep-key.sh). There macOS asks them first, once for each release.
    password=$([ -f "$signing/password" ] && cat "$signing/password" || security find-generic-password -s gorynych-signing -w)
    security import "${p12[1]}" -k "$keychain" -P "$password" -T /usr/bin/codesign > /dev/null
    security set-key-partition-list -S apple-tool:,apple: -s -k "$secret" "$keychain" > /dev/null
    identity=$(security find-identity -p codesigning "$keychain" | awk '/ [0-9A-F]{40} / { print $2; exit }')
    sign=(codesign --force "${runtime[@]}" --keychain "$keychain" --sign "$identity")
else
    echo "No certificate in $signing: signing ad hoc. macOS will ask for all permissions again after this build."
fi
"${sign[@]}" --identifier dev.gorynych.app.draw "$app/Contents/Helpers/gorynych-draw"
"${sign[@]}" --identifier dev.gorynych.app.lay "$app/Contents/Helpers/gorynych-lay"
"${sign[@]}" --identifier dev.gorynych.app.stay "$app/Contents/Helpers/gorynych-stay"
"${sign[@]}" --identifier dev.gorynych.app.ear "$app/Contents/Helpers/gorynych-ear"
"${sign[@]}" --identifier dev.gorynych.app.tunnel "$app/Contents/Helpers/gorynych-tunnel"
"${sign[@]}" --entitlements packaging/macos/gorynych.entitlements --identifier dev.gorynych.app "$app"
codesign --verify --strict --deep "$app"
if LC_ALL=C grep -rlaF "$HOME" "$app"; then
    echo "These files say who has built them." >&2
    exit 1
fi

# The built app opens its own page in a window that nobody sees. A build that cannot do this is not passed on.
data=$(mktemp -d)
GORYNYCH_DATA="$data" "$app/Contents/MacOS/Gorynych" --check
rm -rf "$data"

# Without the marks of the Finder: another unpacker would leave them as files beside the real ones, and the signature
# would not hold.
ditto -c -k --norsrc --noextattr --noqtn --keepParent "$app" dist/Gorynych-macOS.zip
unpacked=$(mktemp -d)
unzip -q dist/Gorynych-macOS.zip -d "$unpacked"
codesign --verify --strict --deep "$unpacked/Gorynych.app"
rm -rf "$unpacked"
du -sh "$app" dist/Gorynych-macOS.zip
