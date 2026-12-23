#!/bin/sh
# Builds the page, then the program with the page inside, into dist/shtab.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/shtab-build}"
(cd web && pnpm install --frozen-lockfile && pnpm build)
cargo build --release -p shtab
mkdir -p dist
# Replaced, not overwritten: macOS ends a running program whose file changes under it.
rm -f dist/shtab
cp "$CARGO_TARGET_DIR/release/shtab" dist/shtab
echo "Готово: $(pwd)/dist/shtab"
