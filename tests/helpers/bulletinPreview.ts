import type { BulletinPreview } from '@/bulletins/queries'

/** When the preview was last saved, as Payload stores it */
export const PREVIEW_SAVED = '2026-12-13T15:31:02.000Z'

/** The version getMediaUrl puts on each of its addresses */
export const PREVIEW_VERSION = `?${encodeURIComponent(PREVIEW_SAVED)}`

const copy = (width: number, height: number) => ({
  url: `/api/media/file/page-${width}x${height}.webp`,
  width,
  height,
  mimeType: 'image/webp',
  filename: `page-${width}x${height}.webp`,
})

/**
 * A bulletin's first page, as previewOf gives it: 800 pixels wide, with the copies Media makes of
 * it (300 and 600 wide, and the square crop, which pages never use). A Letter page on its side, as
 * the church's are, unless given another height.
 */
export function bulletinPreview(height = 618): BulletinPreview {
  const at = (width: number) => Math.round((height * width) / 800)
  return {
    url: '/api/media/file/page.webp',
    updatedAt: PREVIEW_SAVED,
    width: 800,
    height,
    sizes: { thumbnail: copy(300, at(300)), square: copy(500, 500), small: copy(600, at(600)) },
  }
}

/** Its picture's address on a page, through the site (MEDIA_PUBLIC_URL unset) */
export const PREVIEW_SRC = `/api/media/file/page.webp${PREVIEW_VERSION}`

/**
 * Its srcset through the site, for a preview of that height: the 600 copy and the picture, never
 * the 300 copy, which leaves a page of text gray and soft in a box a little narrower than it
 */
export const previewSrcSet = (height = 618, base = '/api/media/file') =>
  [
    `${base}/page-600x${Math.round((height * 600) / 800)}.webp${PREVIEW_VERSION} 600w`,
    `${base}/page.webp${PREVIEW_VERSION} 800w`,
  ].join(', ')
