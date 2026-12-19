import type { StaticImageData } from 'next/image'

import { cn } from '@/utilities/ui'
import NextImage from 'next/image'
import React from 'react'

import type { Props as MediaProps } from '../types'

import { mediaSrc, mediaSrcSet } from '@/media/publicUrl'
import { hintMediaImage } from '../hints'

// A base64 encoded image to use as a placeholder while a built-in photo is loading
const placeholderBlur =
  'data:image/png;base64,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'

// How next/image lays out a picture that fills its positioned parent, kept so a photo from Media
// sits exactly as it did
const FILL_STYLE: React.CSSProperties = {
  position: 'absolute',
  height: '100%',
  width: '100%',
  left: 0,
  top: 0,
  right: 0,
  bottom: 0,
}

/**
 * ImageMedia: a photo from Media, or a built-in one.
 *
 * A photo from Media is a plain <img>, with the copies Payload made of it (300 to 1920 pixels wide,
 * and the photo itself) as its srcset, for the browser to pick from by `size`. Their addresses are
 * straight to storage when MEDIA_PUBLIC_URL is set, else the site's own (src/media/publicUrl.ts):
 * either way the site's server resizes nothing, where Next.js' image optimizer took 1.6 to 10
 * seconds a photo after each deploy emptied its cache. A server component, so a page sends the
 * <img> alone, not the whole Media item.
 *
 * A built-in photo (StaticImageData, from src/HomePage/images and the like) still goes through
 * next/image, which resizes it from the copy in the build.
 */
export const ImageMedia: React.FC<MediaProps> = (props) => {
  const {
    decorative,
    fill,
    pictureClassName,
    imgClassName,
    position,
    preload,
    priority,
    resource,
    size,
    src: staticSrc,
    loading: loadingFromProps,
  } = props

  const isPreload = Boolean(preload ?? priority)
  const loading = loadingFromProps || (!isPreload ? 'lazy' : undefined)
  // Which copy the browser fetches: the width the photo is shown at, at each screen width
  const sizes = size || '100vw'

  if (staticSrc) {
    return (
      <BuiltInImage
        {...props}
        isPreload={isPreload}
        loading={loading}
        sizes={sizes}
        src={staticSrc}
      />
    )
  }

  if (!resource || typeof resource !== 'object') return null
  const src = mediaSrc(resource)
  if (!src) return null
  const srcSet = mediaSrcSet(resource) || undefined
  const { focalX, focalY } = resource
  const focalPosition =
    typeof focalX === 'number' && typeof focalY === 'number' ? `${focalX}% ${focalY}%` : undefined
  const objectPosition = fill ? position || focalPosition : undefined

  hintMediaImage({ src, srcSet, sizes, first: isPreload })

  return (
    <picture className={cn(pictureClassName)}>
      <img
        // What the photo shows, from Media, unless it's only decoration
        alt={decorative ? '' : resource.alt || ''}
        className={cn(imgClassName)}
        decoding="async"
        fetchPriority={isPreload ? 'high' : undefined}
        height={resource.height ?? undefined}
        loading={loading}
        sizes={srcSet ? sizes : undefined}
        src={src}
        srcSet={srcSet}
        style={{
          ...(fill ? FILL_STYLE : undefined),
          // As next/image: no alt text shows while it loads
          color: 'transparent',
          ...(objectPosition ? { objectPosition } : undefined),
        }}
        width={resource.width ?? undefined}
      />
    </picture>
  )
}

/** A photo built into the site, resized by next/image */
const BuiltInImage: React.FC<
  MediaProps & { isPreload: boolean; sizes: string; src: StaticImageData }
> = ({
  alt,
  decorative,
  fill,
  imgClassName,
  isPreload,
  loading,
  pictureClassName,
  position,
  quality,
  sizes,
  src,
}) => (
  <picture className={cn(pictureClassName)}>
    <NextImage
      // What the photo shows, unless it's only decoration
      alt={decorative ? '' : alt || ''}
      blurDataURL={placeholderBlur}
      className={cn(imgClassName)}
      fill={fill}
      loading={loading}
      placeholder="blur"
      preload={isPreload || undefined}
      // Next.js' default, 75, unless given
      quality={quality}
      sizes={sizes}
      src={src}
      style={fill && position ? { objectPosition: position } : undefined}
    />
  </picture>
)
