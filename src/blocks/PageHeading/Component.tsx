import React from 'react'

import { Hero } from '@/components/Hero'
import type { PageHeadingBlock as PageHeadingFields } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'
import { curlyQuotes } from '@/utilities/typography'

/**
 * The top of the page: its heading (the page's title, unless the block has its own) in white, on
 * navy or a photo darkened with navy, centered as on the About, Resources and Contact pages.
 * Short is as tall as the sermons' pages' tops; tall is as tall as the About page's.
 */
export const PageHeadingBlock: React.FC<{
  block: PageHeadingFields
  title: string
  /** Whether it's the page's h1, which only the first section is */
  first: boolean
}> = ({ block, title, first }) => {
  const intro = curlyQuotes(block.intro?.trim() ?? '')
  return (
    <Hero
      align="center"
      compact={block.size !== 'tall'}
      heading={curlyQuotes(block.heading?.trim() || title)}
      headingLevel={first ? 'h1' : 'h2'}
      // As on the fixed pages: at its focal point, with no alt text, since the heading says what
      // the page is, and the navy multiplied into it. Without one, plain navy.
      photo={mediaPhoto(block.photo)}
    >
      {intro && <p>{intro}</p>}
    </Hero>
  )
}
