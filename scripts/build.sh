#!/bin/sh
# Builds the page, then the program with the page inside, into dist/gorynych, and beside it what draws the files of a chat.
set -eu
cd "$(dirname "$0")/.."
export PATH="$HOME/.cargo/bin:$PATH"
export CARGO_TARGET_DIR="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}"
(cd web && pnpm install --frozen-lockfile && pnpm build)
cargo build --release -p gorynych -p gorynych-draw
mkdir -p dist
for program in gorynych gorynych-draw gorynych-lay; do
  # Replaced, not overwritten: macOS ends a running program whose file changes under it.
  rm -f "dist/$program"
  cp "$CARGO_TARGET_DIR/release/$program" "dist/$program"
done
echo "Готово: $(pwd)/dist/gorynych"
