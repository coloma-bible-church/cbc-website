import type { Block } from 'payload'

import { Band } from './Band/config'
import { Invitation } from './Invitation/config'
import { PageHeading } from './PageHeading/config'
import { PhotoAndText } from './PhotoAndText/config'
import { PhotoRows } from './PhotoRows/config'
import { Questions } from './Questions/config'
import { Text } from './Text/config'

/**
 * A section's bar in the admin shows its heading, or big word, after its kind (SectionRowLabel),
 * so a page's folded sections still say which is which
 */
const withHeadingOnBar = (block: Block): Block => ({
  ...block,
  admin: {
    ...block.admin,
    components: {
      ...block.admin?.components,
      Label: {
        path: '@/blocks/RowLabel#SectionRowLabel',
        clientProps: {
          kind: typeof block.labels?.singular === 'string' ? block.labels.singular : block.slug,
        },
      },
    },
  },
})

/**
 * The sections a page in Pages is made of, in the order the admin offers them. Each looks like,
 * and is drawn by the same component as, its part of one of the site's fixed pages.
 */
export const PAGE_BLOCKS: Block[] = [
  PageHeading,
  Band,
  PhotoAndText,
  PhotoRows,
  Questions,
  Invitation,
  Text,
].map(withHeadingOnBar)
