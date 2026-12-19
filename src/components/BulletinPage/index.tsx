import React from 'react'

import type { BulletinPreview } from '@/bulletins/queries'
import { BulletinIcon } from '@/components/Icons'
import { hintMediaImage } from '@/components/Media/hints'
import { mediaSrc, mediaSrcSet } from '@/media/publicUrl'
import { cn } from '@/utilities/ui'

/**
 * A bulletin's first page, as a small sheet of paper: the picture the site made of it, with a
 * hairline edge and a soft shadow that lifts a little when its link is hovered (put it in a link
 * with the `group` class). The box is a Letter page on its side, the church's bulletins' own shape,
 * so the picture fills it; a page of another shape keeps its own inside it, standing at its foot.
 * Without a picture yet, the PDF icon, in the middle of the same box, so a row of them lines up on
 * what's under them either way. Decorative: the link around it names the PDF.
 *
 * The picture is the WebP the site drew, 800 pixels wide, and the 600-pixel copy Media made of it,
 * for the browser to pick from by `sizes`, straight from storage when MEDIA_PUBLIC_URL is set
 * (src/media/publicUrl.ts). Not the 300-pixel copy: a box 128 to 144 pixels wide on a sharp screen
 * would pick it, and a page of text drawn from a copy barely wider than its box comes out gray and
 * soft. Never through Next.js' image optimizer: that fetched it from storage and resized it on the
 * server, for each size a page asked for, which took over a second a picture after each deploy
 * emptied its cache. Its address changes with it, so a new picture is never shown as the old.
 * Loaded as it comes into view, unless `preload`.
 */
export const BulletinPage: React.FC<{
  preview?: BulletinPreview | null
  /**
   * The box's width, e.g. "w-36": its height follows from the shape. Required, since without one
   * the box is only as wide as the icon and too short for it.
   */
  className: string
  /**
   * How wide the box is at each screen width, as an img's sizes ("(min-width: 64rem) 144px,
   * 128px"): what className and the page around it make it. Required, so the browser fetches the
   * copy the box needs.
   */
  sizes: string
  /**
   * The icon's height and width, when there's no picture (h-[4.0625rem] w-[3.25rem]: 65 x 52), at
   * every screen width. Without it, the design's two: 54 x 43 on a phone and 65 x 52 from the lg
   * breakpoint.
   */
  iconClassName?: string
  /** Loaded at once, for a page at the top of the screen */
  preload?: boolean
}> = ({ preview, className, sizes, iconClassName, preload }) => (
  <span
    // Exactly that shape (min-h-0), so a taller page shrinks to fit rather than stretching the box
    className={cn(
      'flex aspect-[11/8.5] min-h-0 justify-center',
      preview ? 'items-end' : 'items-center',
      className,
    )}
    data-bulletin-page={preview ? 'preview' : 'icon'}
  >
    {preview ? (
      <PreviewImage preload={preload} preview={preview} sizes={sizes} />
    ) : (
      // In place of the default, not merged with it: its lg: size would otherwise win from lg up
      <BulletinIcon
        className={iconClassName ?? 'h-[3.35rem] w-[2.68rem] lg:h-[4.0625rem] lg:w-[3.25rem]'}
      />
    )}
  </span>
)

/** The narrowest copy a preview offers: Media's 600-pixel one, never its 300 (see above) */
const PREVIEW_MIN_WIDTH = 600

/**
 * How the picture fills the box, from its shape, so the browser knows its size from its width and
 * height before it loads: as wide as the box if it's at least as wide for its height as a Letter
 * page on its side (11 by 8.5), so it stands at the box's foot; otherwise as tall as the box, in
 * the middle. (Both "auto" gave it no size until it loaded.)
 */
const previewFit = ({ width, height }: Pick<BulletinPreview, 'width' | 'height'>): string =>
  width * 8.5 >= height * 11 ? 'h-auto w-full' : 'h-full w-auto'

const PreviewImage: React.FC<{ preview: BulletinPreview; sizes: string; preload?: boolean }> = ({
  preview,
  sizes,
  preload,
}) => {
  const src = mediaSrc(preview)
  const srcSet = mediaSrcSet(preview, { minWidth: PREVIEW_MIN_WIDTH }) || undefined
  hintMediaImage({ src, srcSet, sizes, first: preload })
  return (
    /* eslint-disable-next-line @next/next/no-img-element -- Media's own copies, not resized on the server */
    <img
      alt=""
      className={cn(
        'block max-h-full max-w-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.2)] ring-1 ring-black/10 transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_6px_16px_rgb(0_0_0/0.25)] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0',
        previewFit(preview),
      )}
      decoding="async"
      fetchPriority={preload ? 'high' : undefined}
      height={preview.height}
      loading={preload ? undefined : 'lazy'}
      sizes={srcSet ? sizes : undefined}
      src={src}
      srcSet={srcSet}
      width={preview.width}
    />
  )
}
