import type { CollectionAfterChangeHook, CollectionAfterDeleteHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import { bulletinPath } from '@/bulletins/urls'
import type { Bulletin } from '@/payload-types'

// The latest bulletin, the list and the sitemap are cached under this tag
export const BULLETINS_TAG = 'bulletins'

export const revalidateBulletin: CollectionAfterChangeHook<Bulletin> = ({
  doc,
  previousDoc,
  req: { payload, context },
}) => {
  if (!context.disableRevalidate) {
    if (doc._status === 'published') {
      const path = bulletinPath(doc)

      payload.logger.info(`Revalidating bulletin at path: ${path}`)

      revalidatePath(path)
      revalidateTag(BULLETINS_TAG, 'max')
    }

    // If the bulletin was previously published, revalidate the old path too. Expire right away
    // when it's unpublished, so it doesn't stay visible to the next visitor.
    if (
      previousDoc?._status === 'published' &&
      (doc._status !== 'published' || previousDoc.slug !== doc.slug)
    ) {
      revalidatePath(bulletinPath(previousDoc))
      revalidateTag(BULLETINS_TAG, doc._status === 'published' ? 'max' : { expire: 0 })
    }
  }
  return doc
}

export const revalidateBulletinDelete: CollectionAfterDeleteHook<Bulletin> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) {
    revalidatePath(bulletinPath(doc))
    revalidateTag(BULLETINS_TAG, { expire: 0 })
  }

  return doc
}
