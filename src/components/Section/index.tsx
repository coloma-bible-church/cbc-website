import { cn } from '@/utilities/ui'
import React from 'react'

/**
 * The design's four bands, each a background with the text that goes on it:
 * - navy: white text, orange or white buttons (Button's default and light variants);
 * - light-gray and off-white: navy headings and text, orange buttons;
 * - accent (the orange): white text and headings, white buttons (the light variant).
 */
export type Band = 'navy' | 'light-gray' | 'off-white' | 'accent'

/** The class that gives an element a band's colors (globals.css), for parts that aren't a Section */
export const bandClass = (band: Band) => `band-${band}`

type SectionProps = Omit<React.HTMLAttributes<HTMLElement>, 'children'> & {
  band?: Band
  /** The element it is; a section by default */
  as?: 'section' | 'div' | 'aside' | 'article'
  /** Whether the content sits in the page's width (the default), or runs edge to edge */
  contained?: boolean
  /** Whether it has the bands' space above and below (the default) */
  spaced?: boolean
  /** Classes for the inner, contained part */
  innerClassName?: string
  children?: React.ReactNode
}

/**
 * One band of a page. Inside it, text-band-heading and text-band-foreground are the band's
 * colors, the focus outline shows on its background, and @container variants (@md:, @3xl:…) follow
 * the band's width.
 */
export const Section: React.FC<SectionProps> = ({
  band = 'off-white',
  as: Tag = 'section',
  contained = true,
  spaced = true,
  className,
  innerClassName,
  children,
  ...props
}) => (
  <Tag
    className={cn(
      bandClass(band),
      '@container bg-band text-band-foreground',
      spaced && 'py-section',
      className,
    )}
    data-band={band}
    {...props}
  >
    {contained ? <div className={cn('container', innerClassName)}>{children}</div> : children}
  </Tag>
)
