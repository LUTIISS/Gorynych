#!/bin/sh
# Builds the page, then the program with the page inside, into dist/fugue.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/fugue-build}"
(cd web && pnpm install --frozen-lockfile && pnpm build)
cargo build --release -p fugue
mkdir -p dist
# Replaced, not overwritten: macOS ends a running program whose file changes under it.
rm -f dist/fugue
cp "$CARGO_TARGET_DIR/release/fugue" dist/fugue
echo "Готово: $(pwd)/dist/fugue"
