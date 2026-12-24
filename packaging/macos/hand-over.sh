#!/bin/zsh
# Lays dist/Gorynych-macOS.zip where every Gorynych on this Mac looks for a newer version of itself (apps/mac/src/update.rs). It
# finds it within ten minutes, tries it, and offers it to the person. Other users of this Mac get it the same way.
set -euo pipefail
cd "${0:A:h}/../.."
shelf="${GORYNYCH_UPDATES:-/Users/Shared/Gorynych}"
version=$(sed -n 's/^version = "\(.*\)"/\1/p' Cargo.toml | head -1)

mkdir -p "$shelf"
# Under another name until all of it is there: somebody may be looking right now.
cp dist/Gorynych-macOS.zip "$shelf/.coming"
chmod 644 "$shelf/.coming"
mv "$shelf/.coming" "$shelf/Gorynych-$version.zip"
for older in "$shelf"/Gorynych-*.zip(N); do
    [ "$older" = "$shelf/Gorynych-$version.zip" ] || rm "$older"
done
# For somebody who has none yet: from here it goes to Applications, and macOS does not ask about it, because it has not
# come through a browser.
rm -rf "$shelf/Gorynych.app"
ditto dist/Gorynych.app "$shelf/Gorynych.app"
ls -l "$shelf"
