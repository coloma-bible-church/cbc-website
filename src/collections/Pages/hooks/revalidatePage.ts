import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import type { Page } from '@/payload-types'
import { PAGES_TAG } from '@/utilities/cacheTags'
import { liveBefore, savedOnlyADraft } from '@/utilities/draftSaves'

// Expired at once, so a page just published shows on the next look, not the one after
const expirePages = () => revalidateTag(PAGES_TAG, { expire: 0 })

/**
 * Shows a publish, an unpublish or a new address at once. A draft or an autosave of a published
 * page leaves the site, and its caches, as they were. What the site showed until now is as
 * noteLiveState noted it before the save: previousDoc is a pending draft whenever there is one.
 */
export const revalidatePage: CollectionAfterChangeHook<Page> = async ({
  doc,
  previousDoc,
  req,
}) => {
  const { payload, context } = req
  if (context.disableRevalidate) return doc
  const before = liveBefore(req, 'pages', doc.id, previousDoc)
  if (await savedOnlyADraft({ collection: 'pages', doc, before, req })) return doc

  if (doc._status === 'published') {
    payload.logger.info(`Revalidating page at path: /${doc.slug}`)
    revalidatePath(`/${doc.slug}`)
    expirePages()
  }

  // If the page was published, its old address too
  if (before.published && (doc._status !== 'published' || before.slug !== doc.slug)) {
    revalidatePath(`/${before.slug}`)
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
