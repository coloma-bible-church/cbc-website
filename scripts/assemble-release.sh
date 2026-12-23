#!/usr/bin/env bash
# Puts a standalone build together as the folder App Service runs: Next.js' server, its static files
# and the public folder, with what Next.js' tracing leaves out. The deploys' "Assemble standalone
# package" step runs it and zips the folder (deploy.yml, and deploy-staging.yml, which uses the
# branch's own copy of this script when it has one). Run from the repository's root after
# `pnpm build:ci`, with node_modules hoisted.
#
#   bash scripts/assemble-release.sh <folder>
set -euo pipefail
R=${1:?usage: assemble-release.sh <folder>}
mkdir -p "$R/.next" "$R/public" "$R/node_modules/@img"
cp -RL .next/standalone/. "$R/"                    # -L dereferences Turbopack's links
cp -R .next/static "$R/.next/static"
cp -R public/. "$R/public/"
cp -RL node_modules/@img/. "$R/node_modules/@img/" # sharp's native libvips isn't traced
bash scripts/copy-voice-runtime.sh "$R"            # nor the speaker model's runtime
# FFmpeg, which cleans up recordings (skipped for an older branch without it)
if [ -f scripts/copy-ffmpeg.sh ]; then bash scripts/copy-ffmpeg.sh "$R"; fi
test -z "$(find "$R" -type l)"                     # fail if any symlink is left
(cd "$R" && node -e "require('sharp')")
# Draws a page with the release's own pdf.js, for the bulletin previews (skipped for an older branch without it)
if [ -f scripts/check-preview-runtime.mjs ]; then node scripts/check-preview-runtime.mjs "$R"; fi
