#!/bin/zsh
# Builds dist/Shtab.app, and dist/Shtab-macOS.zip to pass on. The page and the service are inside the program.
# The programs of the subscriptions are not: the app uses the ones that are installed.
#
# It is signed with the certificate of `certificate.sh`, which says why.
set -euo pipefail
cd "${0:A:h}/../.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/shtab-build}"
export MACOSX_DEPLOYMENT_TARGET=14.0

version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)
signing="${SHTAB_SIGNING:-$HOME/.config/shtab-signing}"
app="dist/Shtab.app"

(cd web && pnpm install --frozen-lockfile && pnpm build)
cargo build --release -p shtab-mac

rm -rf "$app" dist/Shtab-macOS.zip
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
cp "$CARGO_TARGET_DIR/release/shtab-mac" "$app/Contents/MacOS/Shtab"
sed "s/VERSION/$version/" packaging/macos/Info.plist > "$app/Contents/Info.plist"
cp packaging/macos/icon.icns LICENSE THIRD-PARTY.md "$app/Contents/Resources/"
for language in ru en; do
    mkdir -p "$app/Contents/Resources/$language.lproj"
    printf '"CFBundleDisplayName" = "Штаб";\n"CFBundleName" = "Штаб";\n' > "$app/Contents/Resources/$language.lproj/InfoPlist.strings"
done

sign=(codesign --force --sign -)
if [ -f "$signing/shtab.p12" ]; then
    # A keychain for the next few seconds only, so that nothing has to be unlocked or trusted by hand.
    keychain="$(mktemp -d)/shtab.keychain-db"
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
"${sign[@]}" --identifier dev.gorynych.app "$app"
codesign --verify --strict --deep "$app"

# The built app opens its own page in a window that nobody sees. A build that cannot do this is not passed on.
data=$(mktemp -d)
SHTAB_DATA="$data" "$app/Contents/MacOS/Shtab" --check
rm -rf "$data"

# Without the marks of the Finder: another unpacker would leave them as files beside the real ones, and the signature
# would not hold.
ditto -c -k --norsrc --noextattr --noqtn --keepParent "$app" dist/Shtab-macOS.zip
unpacked=$(mktemp -d)
unzip -q dist/Shtab-macOS.zip -d "$unpacked"
codesign --verify --strict --deep "$unpacked/Shtab.app"
rm -rf "$unpacked"
du -sh "$app" dist/Shtab-macOS.zip
