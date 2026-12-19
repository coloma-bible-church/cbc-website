import Image from 'next/image'
import React from 'react'

import type { BulletinPreview } from '@/bulletins/queries'
import { BulletinIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'

/**
 * A bulletin's first page, as a small sheet of paper: the picture the site made of it, with a
 * hairline edge and a soft shadow that lifts a little when its link is hovered (put it in a link
 * with the `group` class). The box is a Letter page on its side, the church's bulletins' own shape,
 * so the picture fills it; a page of another shape keeps its own inside it, standing at its foot.
 * Without a picture yet, the PDF icon, in the middle of the same box, so a row of them lines up on
 * what's under them either way. Decorative: the link around it names the PDF.
 *
 * The picture is sent as the site drew it, a small WebP 800 pixels wide, not through Next.js'
 * image optimizer: that fetched it from storage and resized it on the server, for each size a
 * page asked for, which took over a second a picture after each deploy emptied its cache. Its
 * address changes with it, so browsers keep it (src/media/fileCache.ts). Loaded as it comes into
 * view, unless `preload`.
 */
export const BulletinPage: React.FC<{
  preview?: BulletinPreview | null
  /**
   * The box's width, e.g. "w-36": its height follows from the shape. Required, since without one
   * the box is only as wide as the icon and too short for it.
   */
  className: string
  /**
   * The icon's height and width, when there's no picture (h-[4.0625rem] w-[3.25rem]: 65 x 52), at
   * every screen width. Without it, the design's two: 54 x 43 on a phone and 65 x 52 from the lg
   * breakpoint.
   */
  iconClassName?: string
  /** Loaded at once, for a page at the top of the screen */
  preload?: boolean
}> = ({ preview, className, iconClassName, preload }) => (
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
      <Image
        alt=""
        className="block h-auto max-h-full w-auto max-w-full bg-white shadow-[0_2px_8px_rgb(0_0_0/0.2)] ring-1 ring-black/10 transition duration-200 group-hover:-translate-y-0.5 group-hover:shadow-[0_6px_16px_rgb(0_0_0/0.25)] motion-reduce:transition-none motion-reduce:group-hover:translate-y-0"
        height={preview.height}
        preload={preload}
        src={preview.url}
        unoptimized
        width={preview.width}
      />
    ) : (
      // In place of the default, not merged with it: its lg: size would otherwise win from lg up
      <BulletinIcon
        className={iconClassName ?? 'h-[3.35rem] w-[2.68rem] lg:h-[4.0625rem] lg:w-[3.25rem]'}
      />
    )}
  </span>
)
