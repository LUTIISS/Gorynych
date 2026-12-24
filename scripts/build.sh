#!/bin/sh
# Builds the page, then the program with the page inside, into dist/gorynych.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}"
(cd web && pnpm install --frozen-lockfile && pnpm build)
cargo build --release -p gorynych
mkdir -p dist
# Replaced, not overwritten: macOS ends a running program whose file changes under it.
rm -f dist/gorynych
cp "$CARGO_TARGET_DIR/release/gorynych" dist/gorynych
echo "Готово: $(pwd)/dist/gorynych"
