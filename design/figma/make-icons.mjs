#!/usr/bin/env node
/**
 * Makes the site's icons from the church's logo (design/figma/logo/*.svg):
 *
 *   public/favicon.svg         the mark (cross and Bible, no lettering), white on a navy rounded square
 *   public/logo/cbc-mark-navy.svg and cbc-mark-white.svg  the same mark, for the admin's menu
 *   public/favicon.ico         the same icon at 16, 32 and 48px, as PNGs inside an ICO file
 *   public/apple-touch-icon.png  180 x 180, the white mark on navy
 *   public/og-image.png        1200 x 630, the white logo centered on navy (shared links)
 *
 * Run it from the repository's root after the logo changes:  node design/figma/make-icons.mjs
 * It needs no Figma access, only the exported SVGs.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import sharp from 'sharp'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..')
const NAVY = '#1A3049'

const read = (file) => readFile(join(root, file), 'utf8')
const write = async (file, data) => {
  await mkdir(dirname(join(root, file)), { recursive: true })
  await writeFile(join(root, file), data)
  console.log(`wrote ${file}`)
}

const navyLogo = await read('design/figma/logo/cbc-logo-navy.svg')
const whiteLogo = await read('design/figma/logo/cbc-logo-white.svg')

// The logo is paths only. The first two are the cross and the open Bible; the rest are the
// lettering (COLOMA, BIBLE CHURCH).
const paths = (svg) => [...svg.matchAll(/<path\b[^>]*\/>/g)].map((match) => match[0])
const MARK_PATHS = 2
if (paths(navyLogo).length <= MARK_PATHS) throw new Error('The logo has no lettering to leave out')

// The mark spans x 90 to 706 and y 0 to 445 of the logo's 807 x 664 box. A square around it, with
// a little room on every side, so it reads at 16px without touching the edges.
const MARK_BOX = { x: 76, y: -95, size: 644 }
// The favicon sits on a navy rounded square, so a dark tab bar can't swallow the mark. Its box is
// the same center with more room around the mark, and the corners are 20% of the size.
const ICON_BOX = { x: 28, y: -143, size: 740 }
const ICON_RADIUS = 0.2
const markSvg = (fill, background, box = MARK_BOX, radius = 0) => {
  const { x, y, size } = box
  const shapes = paths(navyLogo)
    .slice(0, MARK_PATHS)
    .map((path) => path.replace(/fill="[^"]*"/, `fill="${fill}"`))
    .join('\n')
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${x} ${y} ${size} ${size}" width="64" height="64">`,
    background
      ? `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="${size * radius}" fill="${background}"/>`
      : '',
    shapes,
    '</svg>',
    '',
  ]
    .filter(Boolean)
    .join('\n')
}

const png = (svg, width, height = width) =>
  sharp(Buffer.from(svg), { density: 384 })
    .resize(width, height, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 } })
    .png()
    .toBuffer()

/** An ICO file holding PNG images (every browser since Vista reads them). */
const ico = (images) => {
  const header = Buffer.alloc(6 + 16 * images.length)
  header.writeUInt16LE(1, 2) // type: icon
  header.writeUInt16LE(images.length, 4)
  let offset = header.length
  images.forEach(({ size, data }, index) => {
    const entry = 6 + 16 * index
    header.writeUInt8(size, entry) // width (0 would mean 256)
    header.writeUInt8(size, entry + 1)
    header.writeUInt16LE(1, entry + 4) // color planes
    header.writeUInt16LE(32, entry + 6) // bits per pixel
    header.writeUInt32LE(data.length, entry + 8)
    header.writeUInt32LE(offset, entry + 12)
    offset += data.length
  })
  return Buffer.concat([header, ...images.map(({ data }) => data)])
}

// The browser-tab icon
const faviconSvg = markSvg('#FFFFFF', NAVY, ICON_BOX, ICON_RADIUS)
await write('public/favicon.svg', faviconSvg)
await write('public/logo/cbc-mark-navy.svg', markSvg(NAVY))
await write('public/logo/cbc-mark-white.svg', markSvg('#FFFFFF'))
const sizes = [16, 32, 48]
const images = []
for (const size of sizes) images.push({ size, data: await png(faviconSvg, size) })
await write('public/favicon.ico', ico(images))

// The home-screen icon: white on navy, filling the square (iOS rounds the corners itself)
await write('public/apple-touch-icon.png', await png(markSvg('#FFFFFF', NAVY), 180))

// The picture a shared link shows
const OG = { width: 1200, height: 630, logoHeight: 420 }
const logo = await sharp(Buffer.from(whiteLogo), { density: 384 })
  .resize({ height: OG.logoHeight })
  .png()
  .toBuffer()
await write(
  'public/og-image.png',
  await sharp({
    create: { width: OG.width, height: OG.height, channels: 3, background: NAVY },
  })
    .composite([{ input: logo, gravity: 'center' }])
    .png()
    .toBuffer(),
)
