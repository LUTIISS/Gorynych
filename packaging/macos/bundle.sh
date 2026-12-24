#!/bin/zsh
# Builds dist/Fugue.app, and dist/Fugue-macOS.zip to pass on. The page and the service are inside the program.
# The programs of the subscriptions are not: the app uses the ones that are installed.
#
# It is signed with the certificate of `certificate.sh`, which says why. The certificate, the id of the app and the folder
# with its data have the name from before it was called Fugue: with other ones macOS and the app would begin anew.
set -euo pipefail
cd "${0:A:h}/../.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/fugue-build}"
export MACOSX_DEPLOYMENT_TARGET=14.0

version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
signing="${FUGUE_SIGNING:-$HOME/.config/shtab-signing}"
app="dist/Fugue.app"

(cd web && pnpm install --frozen-lockfile && pnpm build)
# A program remembers the paths of what it was built from, for its last words. Whoever builds it is no part of them.
paths=("--remap-path-prefix=$HOME=~" "--remap-path-prefix=$HOME/.cargo/registry/src=crates" "--remap-path-prefix=$PWD=.")
CARGO_ENCODED_RUSTFLAGS="${(pj:\x1f:)paths}" cargo build --release -p fugue-mac
voice=$(packaging/macos/whisper.sh)
tunnel=$(packaging/macos/tunnel.sh)

rm -rf "$app" dist/Fugue-macOS.zip
mkdir -p "$app/Contents/MacOS" "$app/Contents/Helpers" "$app/Contents/Resources"
cp "$CARGO_TARGET_DIR/release/fugue-mac" "$app/Contents/MacOS/Fugue"
sed "s/VERSION/$version/" packaging/macos/Info.plist > "$app/Contents/Info.plist"
cp packaging/macos/icon.icns LICENSE THIRD-PARTY.md "$app/Contents/Resources/"
cp "$voice/whisper-cli" "$app/Contents/Helpers/"
cp "$voice"/ggml-silero-*.bin "$app/Contents/Resources/"
cp "$tunnel/fugue-tunnel" "$app/Contents/Helpers/"
cp "$tunnel/licenses.txt" "$app/Contents/Resources/TUNNEL-LICENSES.txt"
node packaging/licenses.ts > "$app/Contents/Resources/LICENSES.txt"
for language in ru en; do
    mkdir -p "$app/Contents/Resources/$language.lproj"
    printf '"CFBundleDisplayName" = "Fugue";\n"CFBundleName" = "Fugue";\n' > "$app/Contents/Resources/$language.lproj/InfoPlist.strings"
done

sign=(codesign --force --sign -)
if [ -f "$signing/shtab.p12" ]; then
    # A keychain for the next few seconds only, so that nothing has to be unlocked or trusted by hand.
    keychain="$(mktemp -d)/fugue.keychain-db"
    secret=$(uuidgen)
    security create-keychain -p "$secret" "$keychain"
    trap 'security delete-keychain "$keychain"' EXIT
    security unlock-keychain -p "$secret" "$keychain"
    security import "$signing/shtab.p12" -k "$keychain" -P "$(cat "$signing/password")" -T /usr/bin/codesign > /dev/null
    security set-key-partition-list -S apple-tool:,apple: -s -k "$secret" "$keychain" > /dev/null
    identity=$(security find-identity -p codesigning "$keychain" | awk '/Shtab Local Signing/ { print $2; exit }')
    sign=(codesign --force --keychain "$keychain" --sign "$identity")
else
    echo "No certificate in $signing: signing ad hoc. macOS will ask for all permissions again after this build."
fi
"${sign[@]}" --identifier dev.gorynych.app.whisper "$app/Contents/Helpers/whisper-cli"
"${sign[@]}" --identifier dev.gorynych.app.tunnel "$app/Contents/Helpers/fugue-tunnel"
"${sign[@]}" --identifier dev.gorynych.app "$app"
codesign --verify --strict --deep "$app"
if LC_ALL=C grep -rlaF "$HOME" "$app"; then
    echo "These files say who has built them." >&2
    exit 1
fi

# The built app opens its own page in a window that nobody sees. A build that cannot do this is not passed on.
data=$(mktemp -d)
FUGUE_DATA="$data" "$app/Contents/MacOS/Fugue" --check
rm -rf "$data"

# Without the marks of the Finder: another unpacker would leave them as files beside the real ones, and the signature
# would not hold.
ditto -c -k --norsrc --noextattr --noqtn --keepParent "$app" dist/Fugue-macOS.zip
unpacked=$(mktemp -d)
unzip -q dist/Fugue-macOS.zip -d "$unpacked"
codesign --verify --strict --deep "$unpacked/Fugue.app"
rm -rf "$unpacked"
du -sh "$app" dist/Fugue-macOS.zip
