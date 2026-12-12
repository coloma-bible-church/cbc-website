import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidateTag } from 'next/cache'

/** The newest hymns are cached under this tag (src/hymns/queries.ts) */
export const HYMNS_TAG = 'hymns'

// A hymn has no drafts: saving one puts it on the site, so it shows on the next load
export const revalidateHymns: CollectionAfterChangeHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag(HYMNS_TAG, { expire: 0 })
  return doc
}

export const revalidateDeletedHymn: CollectionAfterDeleteHook = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag(HYMNS_TAG, { expire: 0 })
  return doc
}
