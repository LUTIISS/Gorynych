#!/bin/zsh
# Builds helpers/ear, which turns speech into text, together with a pinned commit of whisper.cpp, and fetches the small model
# that finds where somebody speaks. Prints the folder with both. The big model is not in the app: it is fetched on demand
# (`crates/core/src/voice.rs`).
set -euo pipefail
cd "${0:A:h}/../.."

commit=96ec4d9823e9d0211944172da35f9f29134af990 # v1.9.6
silence=ggml-silero-v5.1.2.bin
silence_from="https://huggingface.co/ggml-org/whisper-vad/resolve/9ffd54a1e1ee413ddf265af9913beaf518d1639b/$silence"
silence_sum=29940d98d42b91fbd05ce489f3ecf7c72f0a42f027e4875919a28fb4c04ea2cf

made="${CARGO_TARGET_DIR:-$HOME/Library/Caches/gorynych-build}/ear-$(cat packaging/macos/ear.sh helpers/ear/* | shasum -a 256 | cut -c1-12)"
if [ ! -f "$made/gorynych-ear" ]; then
    work=$(mktemp -d)
    trap 'rm -rf "$work"' EXIT
    {
        git init -q "$work/whisper"
        git -C "$work/whisper" fetch -q --depth 1 https://github.com/ggml-org/whisper.cpp "$commit"
        git -C "$work/whisper" checkout -q FETCH_HEAD
        git -C "$work/whisper" apply "$PWD/helpers/ear/whisper.patch"
        cmake -S helpers/ear -B "$work/build" "-DWHISPER_SOURCE=$work/whisper" -DCMAKE_BUILD_TYPE=Release \
            -DCMAKE_OSX_ARCHITECTURES=arm64 -DCMAKE_OSX_DEPLOYMENT_TARGET=14.0 -DGGML_NATIVE=OFF -DGGML_OPENMP=OFF \
            -DGGML_METAL=ON -DGGML_METAL_EMBED_LIBRARY=ON
        cmake --build "$work/build" --target gorynych-ear --parallel
        curl -fsSL --retry 3 -o "$work/$silence" "$silence_from"
        echo "$silence_sum  $work/$silence" | shasum -a 256 -c -

        # It has to answer before it goes into an app. The model for that is one of their tests and has nothing learned in it.
        coproc "$work/build/bin/gorynych-ear" "$work/whisper/models/for-tests-ggml-tiny.bin" "$work/$silence"
        print -p '{"listen":"a","sound":"AAAA"}'
        said=""
        while [[ "$said" != *'"ready":true'* || "$said" != *'"speech":['* ]]; do
            read -r -p -t 120 line || { echo "gorynych-ear does not answer: $said"; exit 1 }
            said+="$line"
        done

        mkdir -p "$made"
        cp "$work/whisper/LICENSE" "$made/whisper-LICENSE"
        cp "$work/$silence" "$made/"
        cp "$work/build/bin/gorynych-ear" "$made/"
    } >&2
fi
echo "$made"
