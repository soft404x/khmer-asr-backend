#!/bin/sh
set -eu
umask 077
cd "$(dirname "$0")/.."
[ "$(uname -s)" = Darwin ] || { echo "This native dependency setup targets macOS"; exit 1; }
mkdir -p .runtime
tmp=$(mktemp -d .runtime/build.XXXXXXXX)
trap 'rm -f "$tmp"/sherpa.tar.gz "$tmp"/c-api.h "$tmp"/libsherpa-onnx-c-api.dylib "$tmp"/LICENSE "$tmp"/recognize; rmdir "$tmp"' EXIT
if [ -n "${SHERPA_ARCHIVE:-}" ]; then
  cp "$SHERPA_ARCHIVE" "$tmp/sherpa.tar.gz"
else
  curl --proto '=https' --proto-redir '=https' -fsSL --max-time 120 https://pub.dev/api/archives/sherpa_onnx_macos-2.0.4.tar.gz -o "$tmp/sherpa.tar.gz"
fi
echo "2ac069adc9a24f51c09d81b3fbb9dd0def250ee4d756f735b07cd8b31a97f5c7  $tmp/sherpa.tar.gz" | shasum -a 256 -c -
base=macos/sherpa_onnx_macos/sherpa-onnx.xcframework/macos-arm64_x86_64
tar -xOf "$tmp/sherpa.tar.gz" "$base/Headers/sherpa-onnx/c-api/c-api.h" > "$tmp/c-api.h"
tar -xOf "$tmp/sherpa.tar.gz" "$base/libsherpa-onnx-c-api.dylib" > "$tmp/libsherpa-onnx-c-api.dylib"
tar -xOf "$tmp/sherpa.tar.gz" LICENSE > "$tmp/LICENSE"
clang -std=c17 -O2 -Wall -Wextra -Werror -I"$tmp" native/recognize.c -L"$tmp" -lsherpa-onnx-c-api -Wl,-rpath,@loader_path -o "$tmp/recognize"
mv "$tmp/libsherpa-onnx-c-api.dylib" "$tmp/recognize" "$tmp/LICENSE" .runtime/
