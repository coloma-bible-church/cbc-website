import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import type { Page } from '@/payload-types'

/** The published pages, their addresses and the sitemap are cached under this tag */
export const PAGES_TAG = 'pages'

// Expired at once, so a page just published shows on the next look, not the one after
const expirePages = () => revalidateTag(PAGES_TAG, { expire: 0 })

/** Shows a publish, an unpublish or a new address at once */
export const revalidatePage: CollectionAfterChangeHook<Page> = ({
  doc,
  previousDoc,
  req: { payload, context },
}) => {
  if (!context.disableRevalidate) {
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
