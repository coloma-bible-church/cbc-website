import type { Block } from 'payload'

import { Band } from './Band/config'
import { Invitation } from './Invitation/config'
import { PageHeading } from './PageHeading/config'
import { PhotoAndText } from './PhotoAndText/config'
import { PhotoRows } from './PhotoRows/config'
import { Questions } from './Questions/config'
import { Text } from './Text/config'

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
]
