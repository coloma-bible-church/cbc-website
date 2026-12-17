import React from 'react'

import type { Page } from '@/payload-types'

import { BandBlock } from './Band/Component'
import { InvitationBlock } from './Invitation/Component'
import { PageHeadingBlock } from './PageHeading/Component'
import { PhotoAndTextBlock } from './PhotoAndText/Component'
import { PhotoRowsBlock } from './PhotoRows/Component'
import { QuestionsBlock } from './Questions/Component'
import { TextBlock } from './Text/Component'

/** A page's sections, top to bottom. Each section's anchor and headings' ids come from its id. */
export const RenderBlocks: React.FC<{ blocks: Page['layout']; title: string }> = ({
  blocks,
  title,
}) => (
  <>
    {(blocks ?? []).map((block, index) => {
      const id = `section-${block.id ?? index}`
      switch (block.blockType) {
        case 'pageHeading':
          return <PageHeadingBlock block={block} first={index === 0} key={id} title={title} />
        case 'band':
          return <BandBlock block={block} id={id} key={id} />
        case 'photoAndText':
          return <PhotoAndTextBlock block={block} id={id} key={id} />
        case 'photoRows':
          return <PhotoRowsBlock block={block} id={id} key={id} />
        case 'questions':
          return <QuestionsBlock block={block} id={id} key={id} />
        case 'invitation':
          return <InvitationBlock block={block} id={id} key={id} />
        case 'text':
          return <TextBlock block={block} key={id} />
        default:
          return null
      }
    })}
  </>
)
