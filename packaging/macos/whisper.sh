#!/bin/zsh
# Makes what turns speech into text: whisper-cli from a pinned commit of whisper.cpp, and the small model that finds
# where somebody speaks. Prints the folder with both. The big model is not in the app: it is fetched on demand
# (`crates/core/src/voice.rs`).
set -euo pipefail

version=v1.9.6
commit=96ec4d9823e9d0211944172da35f9f29134af990
silence=ggml-silero-v5.1.2.bin
silence_from="https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/$silence"
silence_sum=29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf

made="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}/whisper-$version"
if [ ! -f "$made/whisper-cli" ]; then
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    {
        git init -q "$work"
        git -C "$work" fetch -q --depth 1 https://github.com/ggml-org/whisper.cpp "$commit"
        git -C "$work" checkout -q FETCH_HEAD
        cmake -S "$work" -B "$work/build" -DCMAKE_BUILD_TYPE=Release -DCMAKE_OSX_ARCHITECTURES=arm64 \
            -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 -DBUILD_SHARED_LIBS=OFF -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
            -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON -DWHISPER_BUILD_TESTS=OFF -DWHISPER_BUILD_SERVER=OFF
        cmake --build "$work/build" --config Release --target whisper-cli --parallel
        curl -fsSL --retry 3 -o "$work/$silence" "$silence_from"
        echo "$silence_sum  $work/$silence" | shasum -a 256 -c -
        mkdir -p "$made"
        cp "$work/LICENSE" "$made/whisper-LICENSE"
        cp "$work/$silence" "$made/"
        cp "$work/build/bin/whisper-cli" "$made/"
    } >&2
fi
echo "$made"
