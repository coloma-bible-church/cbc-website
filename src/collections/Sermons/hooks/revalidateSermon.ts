import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
} from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import type { Sermon } from '../../../payload-types'
import { buildSearchText } from './deriveSermonFields'

// Lists, filters and the podcast feed are cached under this tag
export const SERMONS_TAG = 'sermons'

export const revalidateSermon: CollectionAfterChangeHook<Sermon> = ({
  doc,
  previousDoc,
  req: { payload, context },
}) => {
  if (!context.disableRevalidate) {
    if (doc._status === 'published') {
      const path = `/sermons/${doc.slug}`

      payload.logger.info(`Revalidating sermon at path: ${path}`)

      revalidatePath(path)
      revalidateTag(SERMONS_TAG, 'max')
    }

    // If the sermon was previously published, revalidate the old path too
    if (
      previousDoc?._status === 'published' &&
      (doc._status !== 'published' || previousDoc.slug !== doc.slug)
    ) {
      revalidatePath(`/sermons/${previousDoc.slug}`)
      revalidateTag(SERMONS_TAG, 'max')
    }
  }
  return doc
}

export const revalidateSermonDelete: CollectionAfterDeleteHook<Sermon> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) {
    revalidatePath(`/sermons/${doc?.slug}`)
    revalidateTag(SERMONS_TAG, 'max')
  }

  return doc
}

// Speakers and series appear in sermon lists and filters
export const revalidateSermonLists = ({
  doc,
  req: { context },
}: {
  doc: unknown
  req: { context: Record<string, unknown> }
}) => {
  if (!context.disableRevalidate) revalidateTag(SERMONS_TAG, 'max')
  return doc
}

/**
 * Sermons' search text includes their speaker's name and series title. When one is renamed,
 * update that text directly, so sermons don't get republished or gain a version.
 */
export const refreshSermonsOnRename =
  (
    field: 'speaker' | 'series',
    nameField: 'name' | 'title',
  ): NonNullable<NonNullable<CollectionConfig['hooks']>['afterChange']>[number] =>
  async ({ doc, previousDoc, operation, req }) => {
    if (operation !== 'update' || previousDoc?.[nameField] === doc[nameField]) return doc

    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { [field]: { equals: doc.id } },
      depth: 0,
      draft: true,
      pagination: false,
      req,
    })
    for (const sermon of docs) {
      await req.payload.db.updateOne({
        collection: 'sermons',
        id: sermon.id,
        data: { searchText: await buildSearchText(req, sermon) },
        req,
      })
    }
    return doc
  }
