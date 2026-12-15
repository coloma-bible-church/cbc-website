import React from 'react'

import { Hero } from '@/components/Hero'
import type { PageHeadingBlock as PageHeadingFields } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'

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
  const photo = mediaPhoto(block.photo)
  const intro = block.intro?.trim()
  return (
    <Hero
      align="center"
      compact={block.size !== 'tall'}
      heading={block.heading?.trim() || title}
      headingLevel={first ? 'h1' : 'h2'}
      imageAlt=""
      imagePosition={photo?.position}
      imageQuality={75}
      media={photo?.media}
      // Multiplied into a photo, as on the fixed pages; without one, navy multiplied into navy
      // would be darker than the design's
      overlay={photo ? 'multiply' : 'normal'}
    >
      {intro && <p>{intro}</p>}
    </Hero>
  )
}
