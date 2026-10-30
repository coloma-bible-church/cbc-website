#!/usr/bin/env bash
# Copies what suggesting speakers needs at run time into a standalone release folder (the deploy's
# "Assemble standalone package" step): Next.js traces these packages' JavaScript but not ONNX
# Runtime's native binaries. Keeps only the Linux x64 binaries App Service uses, then checks that
# both load. Run from the repository's root after `pnpm build`, with node_modules hoisted.
set -euo pipefail
release=$1
for package in onnxruntime-node onnxruntime-common mpg123-decoder @wasm-audio-decoders/common @eshaz/web-worker; do
  rm -rf "$release/node_modules/$package"
  mkdir -p "$(dirname "$release/node_modules/$package")"
  cp -RL "node_modules/$package" "$release/node_modules/$package"
done
bin="$release/node_modules/onnxruntime-node/bin/napi-v6"
find "$bin" -mindepth 1 -maxdepth 1 ! -name linux -exec rm -rf {} +
find "$bin/linux" -mindepth 1 -maxdepth 1 ! -name x64 -exec rm -rf {} +
(cd "$release" && node -e "require('onnxruntime-node'); import('mpg123-decoder').then((m) => new m.MPEGDecoder().ready)")
