#!/bin/sh
# Build, pack, and verify the Kratos / RUNSTR SpellboundOS watch app (API 2).
# Requires SpellboundFit repository at ../SpellboundFit (override with SPELLBOUND_ROOT).
set -eu

DIR=$(cd "$(dirname "$0")" && pwd)
SPELLBOUND_ROOT="${SPELLBOUND_ROOT:-$DIR/../../SpellboundFit}"
SDK="${SDK:-$SPELLBOUND_ROOT/sdk}"
SB="${SB:-$SPELLBOUND_ROOT/build/pixel-watch3/spellbound}"

mkdir -p "$DIR/build"

if [ -z "${WASM_LD:-}" ] && ! command -v wasm-ld >/dev/null 2>&1; then
  NDK_LD=$(ls -1 "$HOME"/Android/Sdk/ndk/*/toolchains/llvm/prebuilt/linux-x86_64/bin/wasm-ld 2>/dev/null | tail -n 1 || true)
  if [ -n "$NDK_LD" ]; then
    export WASM_LD="$NDK_LD"
  fi
fi

"$SDK/build.sh" "$DIR/kratos_watch.c" "$DIR/build/module.wasm"
"$SB" apps pack "$DIR/build/module.wasm" "$DIR/manifest.json" "$DIR/build/kratos-watch.wasm"
"$SB" apps check "$DIR/build/kratos-watch.wasm" "$DIR"
