import type { StaticImageData } from 'next/image'

import { cn } from '@/utilities/ui'
import NextImage from 'next/image'
import React from 'react'

import type { Props as MediaProps } from '../types'

import { mediaSrc, mediaSrcSet } from '@/media/publicUrl'
import { hintMediaImage } from '../hints'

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
    resource,
    size,
    src: staticSrc,
    loading: loadingFromProps,
  } = props

  const isPreload = Boolean(preload)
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
      className={cn(imgClassName)}
      fill={fill}
      loading={loading}
      // While it loads, a blurred copy of this photo, which Next.js makes of it in the build: none
      // for a picture it makes none of, such as an SVG
      placeholder={src.blurDataURL ? 'blur' : 'empty'}
      preload={isPreload || undefined}
      // Next.js' default, 75, unless given
      quality={quality}
      sizes={sizes}
      src={src}
      style={fill && position ? { objectPosition: position } : undefined}
    />
  </picture>
)
