// Whether this build of the site can draw a bulletin's preview where it runs: the script that draws
// in a process of its own, pdf.js, its worker and standard fonts, the canvas's native binary and
// sharp, all found and working. The deploy's preflight asks before the build goes live
// (scripts/preflight.sh).
import sharp from 'sharp'

import { renderFirstPage } from './render'
import { samplePdf } from './samplePdf'

const WIDTH = 300

/**
 * Draws the made-up bulletin's first page and checks the text came out: a page drawn without its
 * fonts is blank there. Throws, saying what's wrong, if it can't.
 */
export async function checkPreviews(): Promise<{ width: number; height: number }> {
  const page = await renderFirstPage(samplePdf(), { width: WIDTH })
  if (page.width !== WIDTH || page.height !== Math.round((WIDTH * 792) / 612)) {
    throw new Error(`The page came out ${page.width} by ${page.height}`)
  }
  // The left column's text, under the heading: dark letters on white
  const scale = WIDTH / 612
  const { channels } = await sharp(page.data)
    .extract({
      left: Math.round(54 * scale),
      top: Math.round(190 * scale),
      width: Math.round(200 * scale),
      height: Math.round(160 * scale),
    })
    .stats()
  const darkest = Math.min(...channels.slice(0, 3).map(({ min }) => min))
  if (darkest > 128) throw new Error('The page’s text didn’t come out: are its fonts missing?')
  return { width: page.width, height: page.height }
}

let passed: Promise<{ width: number; height: number }> | undefined

/** checkPreviews, once per server: after it passes, the answer's kept, so asking costs nothing */
export function checkPreviewsOnce(): Promise<{ width: number; height: number }> {
  passed ??= checkPreviews().catch((err) => {
    passed = undefined
    throw err
  })
  return passed
}
