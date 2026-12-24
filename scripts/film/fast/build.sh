#!/bin/sh
# clang (with wasm-ld) -> docs/assets/film/film-fast.js
cd "$(dirname "$0")"
clang --target=wasm32 -O3 -msimd128 -ffast-math -nostdlib -fvisibility=hidden -Wl,--no-entry -Wl,--export-dynamic -Wl,-z,stack-size=65536 -Wl,--export-memory -o /tmp/fast.wasm fast.c || exit 1
python3 wrap.py /tmp/fast.wasm ../../../docs/assets/film/film-fast.js
