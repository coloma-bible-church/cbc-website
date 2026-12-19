// What the hero photo preview (HeroCropPreview) shows: the shapes of the wide band at the top of a
// page and which copy of the photo fills the frames. Not client-only, so tests can read it.
import type { Media } from '@/payload-types'

/** What of a Media item the preview and the photo warning need */
export type PreviewPhoto = Pick<
  Media,
  'width' | 'height' | 'focalX' | 'focalY' | 'url' | 'updatedAt' | 'sizes'
>

/** Which of Hero's heights a photo field's band has */
export type HeroBand = 'full' | 'short' | 'compact'

/**
 * The band's shape on a phone and on a computer, from src/components/Hero. Its min-h-hero is
 * clamp(21.6875rem, 14.8873rem + 29.0141vw, 41rem): 351px tall at a 390px phone and 652px at a
 * 1425px computer (656px from 1440px up). That is the Home and About pages ('full'). The Sermons,
 * Resources and Contact pages ('short') are 280px on a phone and the same on a computer. A heading
 * on Pages that isn't Tall ('compact') has no minimum height: it's only as tall as its words, so
 * its frames are a typical one (the header, padding, a heading and a sentence), not a measure.
 */
export const HERO_FRAMES: Record<
  HeroBand,
  readonly { key: 'phone' | 'computer'; label: string; width: number; height: number }[]
> = {
  full: [
    { key: 'phone', label: 'On a phone', width: 390, height: 351 },
    { key: 'computer', label: 'On a computer', width: 1425, height: 652 },
  ],
  short: [
    { key: 'phone', label: 'On a phone', width: 390, height: 280 },
    { key: 'computer', label: 'On a computer', width: 1425, height: 652 },
  ],
  compact: [
    { key: 'phone', label: 'On a phone', width: 390, height: 220 },
    { key: 'computer', label: 'On a computer', width: 1425, height: 300 },
  ],
}

/** Said under the frames of a band whose height depends on what's in it */
export const COMPACT_BAND_NOTE =
  'A short heading’s band is only as tall as its words, so these frames show a typical one. ' +
  'Choose Tall for the full height.'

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
