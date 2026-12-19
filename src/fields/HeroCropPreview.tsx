import React from 'react'

import { getMediaUrl } from '@/utilities/getMediaUrl'
import { publicUrl } from '@/media/publicUrl'

import {
  COMPACT_BAND_NOTE,
  HERO_FRAMES,
  heroPreviewSource,
  type HeroBand,
  type PreviewPhoto,
} from './heroCrop'

const baseClass = 'hero-crop-preview'

/** Says what the pair of frames is, for screen readers (the frames' own pictures are decoration) */
export const HERO_PREVIEW_LABEL = 'Preview of how the top of the page crops this photo'

/**
 * Under a hero photo field: the wide band at the top of the site's pages as a phone and a computer
 * draw it (src/components/Hero), in two small frames of the same shapes, with the photo
 * cropped by object-fit: cover at its focal point, as the site crops it. The pictures are
 * decorative copies of the photo (the smaller copy Payload made of it, not the original).
 */
export function HeroCropPreview({
  photo,
  band = 'full',
}: {
  photo: PreviewPhoto
  band?: HeroBand
}) {
  const source = heroPreviewSource(photo)
  if (!source) return null
  const src = publicUrl(getMediaUrl(source, photo.updatedAt))
  const { focalX, focalY } = photo
  const position =
    typeof focalX === 'number' && typeof focalY === 'number' ? `${focalX}% ${focalY}%` : undefined
  return (
    <div aria-label={HERO_PREVIEW_LABEL} className={baseClass} role="group">
      {HERO_FRAMES[band].map(({ key, label, width, height }) => (
        <div className={`${baseClass}__item ${baseClass}__item--${key}`} key={key}>
          <p className={`field-description ${baseClass}__label`}>{label}</p>
          <div
            className={`${baseClass}__frame`}
            data-frame={key}
            style={{ aspectRatio: `${width} / ${height}` }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- a preview of Media's own copy */}
            <img
              alt=""
              className={`${baseClass}__image`}
              src={src}
              style={{ objectFit: 'cover', objectPosition: position }}
            />
          </div>
        </div>
      ))}
      {band === 'compact' ? (
        <p className={`field-description ${baseClass}__note`}>{COMPACT_BAND_NOTE}</p>
      ) : null}
    </div>
  )
}
