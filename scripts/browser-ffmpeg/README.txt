FFmpeg for the browser
======================

The website uses this to clean up a sermon recording on an editor's own device.

ffmpeg-core.js and ffmpeg-core.wasm are the single-threaded build from the npm package
@ffmpeg/core 0.13.0 (dist/esm), unchanged. The website stores and sends ffmpeg-core.wasm
compressed with gzip; uncompressed, it's the package's own file.

License: GNU General Public License, version 2 or later (GPL-2.0-or-later). COPYING.txt, beside
this file, is version 3 of that license.

Source code: https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.13.0
The Dockerfile there names the commit (or release file) of FFmpeg and of every library in the build,
and how to build it.
