import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import type { Page } from '@/payload-types'
import { PAGES_TAG } from '@/utilities/cacheTags'
import { savedOnlyADraft } from '@/utilities/draftSaves'

// Expired at once, so a page just published shows on the next look, not the one after
const expirePages = () => revalidateTag(PAGES_TAG, { expire: 0 })

/**
 * Shows a publish, an unpublish or a new address at once. A draft or an autosave of a published
 * page leaves the site, and its caches, as they were.
 */
export const revalidatePage: CollectionAfterChangeHook<Page> = async ({
  doc,
  previousDoc,
  req,
}) => {
  const { payload, context } = req
  if (context.disableRevalidate) return doc
  if (await savedOnlyADraft({ collection: 'pages', doc, previousDoc, req })) return doc

  if (doc._status === 'published') {
    payload.logger.info(`Revalidating page at path: /${doc.slug}`)
    revalidatePath(`/${doc.slug}`)
    expirePages()
  }

  // If the page was published, its old address too
  if (
    previousDoc?._status === 'published' &&
    (doc._status !== 'published' || previousDoc.slug !== doc.slug)
  ) {
    revalidatePath(`/${previousDoc.slug}`)
    expirePages()
  }
  return doc
}

export const revalidateDelete: CollectionAfterDeleteHook<Page> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) {
    revalidatePath(`/${doc?.slug}`)
    expirePages()
  }

  return doc
}
