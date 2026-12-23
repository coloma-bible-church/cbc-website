/**
 * Where the site serves FFmpeg's browser build, put there by scripts/copy-browser-ffmpeg.mjs. To move
 * to a newer version, give `@ffmpeg/ffmpeg` and `@ffmpeg/core` in package.json the same exact
 * version, and change it here and in scripts/browser-ffmpeg/README.txt (a test fails until they
 * agree). Then clean up a recording in a browser, and listen to it.
 */
export const FFMPEG_CORE = '/ffmpeg/0.13.0'
