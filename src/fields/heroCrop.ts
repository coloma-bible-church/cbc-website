// What the hero photo preview (HeroCropPreview) shows: the shapes of the wide band at the top of a
// page and which copy of the photo fills the frames. Not client-only, so tests can read it.
import type { Media } from '@/payload-types'

/** What of a Media item the preview and the photo warning need */
export type PreviewPhoto = Pick<
  Media,
  'width' | 'height' | 'focalX' | 'focalY' | 'url' | 'updatedAt' | 'sizes'
>

/**
 * The band's shape on a phone and on a computer, from src/components/Hero: its min-h-hero is
 * clamp(21.6875rem, 14.8873rem + 29.0141vw, 41rem), 351px tall at a 390px phone, and 656px on the
 * 1425px-wide computer.
 */
export const HERO_FRAMES = [
  { key: 'phone', label: 'On a phone', width: 390, height: 351 },
  { key: 'computer', label: 'On a computer', width: 1425, height: 656 },
] as const

// The smaller copies Payload makes (src/collections/Media.ts), in the order to try: enough for a
// frame a few hundred pixels wide, and far lighter than the 2560-pixel original
const PREVIEW_COPIES = ['small', 'medium', 'thumbnail'] as const

/**
 * The address (Payload's, not yet versioned) of the picture to fill the frames: a smaller copy of
 * the photo, or the photo itself when it has none. Undefined without a picture.
 */
export function heroPreviewSource(photo: PreviewPhoto): string | undefined {
  for (const name of PREVIEW_COPIES) {
    const url = photo.sizes?.[name]?.url
    if (url) return url
  }
  return photo.url ?? undefined
}
