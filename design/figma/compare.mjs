#!/usr/bin/env node
/**
 * Puts a frame of the Figma design and a full-page screenshot of the site side by side, at the
 * same width, so the two can be compared band by band. The frames stay on your computer (see
 * README.md), and so does what this writes: give it a path outside the repository.
 *
 *   node design/figma/compare.mjs <frame> <screenshot.png> <out.png> [options]
 *
 * <frame> is a frame's file name in frames/ without ".png" (homepage, home-mobile, about, …) or a
 * path to a PNG. The screenshot is scaled to the frame's width, so a 390-wide phone screenshot
 * lines up with the 393-wide phone frame.
 *
 *   --from <y>        Start at this row, in the frame's pixels (default 0)
 *   --to <y>          Stop at this row (default: the bottom of the taller picture)
 *   --frames <dir>    Where the frame PNGs are (default: frames/ next to this script)
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import sharp from 'sharp'

const HERE = path.dirname(fileURLToPath(import.meta.url))

/**
 * Frames that weren't exported at 1x. Homepage is 1440 x 30364 in Figma, so Figma rendered it at
 * 0.54 to stay under 16384 pixels tall; its content ends at row 1401 of the PNG (2594 at 1x).
 */
const FRAMES = {
  homepage: { width: 1440, rows: 1401 },
}

const GAP = 16

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    from: { type: 'string' },
    to: { type: 'string' },
    frames: { type: 'string' },
    help: { type: 'boolean', short: 'h' },
  },
})

if (values.help || positionals.length !== 3) {
  console.log(
    'Usage: node design/figma/compare.mjs <frame> <screenshot.png> <out.png> [--from y] [--to y] [--frames dir]',
  )
  process.exit(values.help ? 0 : 1)
}

const [frameArg, screenshotPath, outPath] = positionals
const framesDir = values.frames ?? path.join(HERE, 'frames')
const framePath = frameArg.endsWith('.png') ? frameArg : path.join(framesDir, `${frameArg}.png`)
if (!existsSync(framePath)) {
  console.error(`No frame at ${framePath}. Export the frames first (README.md), or pass --frames.`)
  process.exit(1)
}

/** The frame at 1x: only its content rows, scaled up if Figma exported it smaller */
async function loadFrame() {
  const known = FRAMES[path.basename(framePath, '.png')]
  const image = sharp(framePath)
  const { width, height } = await image.metadata()
  if (!known) return { buffer: await image.png().toBuffer(), width, height }
  const rows = Math.min(known.rows, height)
  const buffer = await image
    .extract({ left: 0, top: 0, width, height: rows })
    .resize({ width: known.width })
    .png()
    .toBuffer()
  return { buffer, width: known.width, height: Math.round((rows * known.width) / width) }
}

/** The screenshot at the frame's width */
async function loadScreenshot(width) {
  const { data, info } = await sharp(screenshotPath)
    .resize({ width })
    .png()
    .toBuffer({ resolveWithObject: true })
  return { buffer: data, width: info.width, height: info.height }
}

/** Rows from..to of a picture, padded with white below if it's shorter */
async function rows(picture, from, to) {
  const top = Math.min(from, picture.height)
  const height = Math.max(0, Math.min(to, picture.height) - top)
  const background = { r: 255, g: 255, b: 255, alpha: 1 }
  const canvas = sharp({
    create: { width: picture.width, height: to - from, channels: 4, background },
  })
  if (height === 0) return canvas.png().toBuffer()
  const part = await sharp(picture.buffer)
    .extract({ left: 0, top, width: picture.width, height })
    .toBuffer()
  return canvas
    .composite([{ input: part, top: 0, left: 0 }])
    .png()
    .toBuffer()
}

const frame = await loadFrame()
const shot = await loadScreenshot(frame.width)
const from = Number(values.from ?? 0)
const to = Number(values.to ?? Math.max(frame.height, shot.height))
if (!(to > from)) {
  console.error('--to must be below --from')
  process.exit(1)
}

const [left, right] = await Promise.all([rows(frame, from, to), rows(shot, from, to)])
await sharp({
  create: {
    width: frame.width * 2 + GAP,
    height: to - from,
    channels: 4,
    background: { r: 255, g: 0, b: 255, alpha: 1 },
  },
})
  .composite([
    { input: left, top: 0, left: 0 },
    { input: right, top: 0, left: frame.width + GAP },
  ])
  .png()
  .toFile(outPath)

console.log(
  `Design (left, ${frame.width} x ${frame.height}) and site (right, ${shot.width} x ${shot.height}), rows ${from}–${to}: ${outPath}`,
)
