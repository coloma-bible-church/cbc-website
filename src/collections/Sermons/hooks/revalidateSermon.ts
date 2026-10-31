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
// Who preached which recording, for speaker suggestions and the speaker check (src/sermons/voice).
// Expired at once rather than refreshed in the background, so a speaker just corrected shows in
// the check on the next look, not the one after.
export const VOICES_TAG = 'voices'
export const expireVoices = () => revalidateTag(VOICES_TAG, { expire: 0 })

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

    // If the sermon was previously published, revalidate the old path too. Expire right away
    // when it's unpublished, so it doesn't stay visible to the next visitor.
    if (
      previousDoc?._status === 'published' &&
      (doc._status !== 'published' || previousDoc.slug !== doc.slug)
    ) {
      revalidatePath(`/sermons/${previousDoc.slug}`)
      revalidateTag(SERMONS_TAG, doc._status === 'published' ? 'max' : { expire: 0 })
    }
    if (doc._status === 'published' || previousDoc?._status === 'published') expireVoices()
  }
  return doc
}

export const revalidateSermonDelete: CollectionAfterDeleteHook<Sermon> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) {
    revalidatePath(`/sermons/${doc?.slug}`)
    revalidateTag(SERMONS_TAG, { expire: 0 })
    expireVoices()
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
  if (!context.disableRevalidate) {
    revalidateTag(SERMONS_TAG, 'max')
    // Speakers' names, and recordings, are part of what the voices cache holds
    expireVoices()
  }
  return doc
}

// How many of a sermon's latest versions a rename reads at a time; each comes with its outline
const VERSION_PAGE = 50

/**
 * Sermons' search text includes their speaker's name and series title. When one is renamed,
 * update that text directly, so sermons don't get republished or gain a version: in the main
 * documents, which the site searches, and in each sermon's latest version, which the admin lists
 * and searches.
 */
export const refreshSermonsOnRename =
  (
    field: 'speaker' | 'series',
    nameField: 'name' | 'title',
  ): NonNullable<NonNullable<CollectionConfig['hooks']>['afterChange']>[number] =>
  async ({ doc, previousDoc, operation, req }) => {
    if (operation !== 'update' || previousDoc?.[nameField] === doc[nameField]) return doc

    // buildSearchText looks up the speaker and series each time, and a sermon's latest version
    // mostly has the same fields as its main document, so build each text once
    const texts = new Map<string, Promise<string>>()
    const searchTextOf = (sermon: Parameters<typeof buildSearchText>[1]) => {
      const { title, description, passageLabel, speaker, series } = sermon
      const key = JSON.stringify([title, description, passageLabel, speaker, series])
      if (!texts.has(key)) texts.set(key, buildSearchText(req, sermon))
      return texts.get(key)!
    }

    // The main documents hold the published state; reading drafts would put unpublished text
    // into what the public search matches
    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { [field]: { equals: doc.id } },
      depth: 0,
      draft: false,
      pagination: false,
      select: {
        title: true,
        description: true,
        passageLabel: true,
        speaker: true,
        series: true,
        searchText: true,
      },
      req,
    })
    // Keeping their updatedAt (null leaves it as it is): the admin shows a sermon's draft as
    // pending only while it's newer than the sermon, and the rename isn't an edit of either
    for (const sermon of docs) {
      const searchText = await searchTextOf(sermon)
      if (searchText === sermon.searchText) continue
      await req.payload.db.updateOne({
        collection: 'sermons',
        id: sermon.id,
        data: { searchText, updatedAt: null },
        req,
      })
    }

    // The latest versions that name it, each with text from its own fields: an editor's draft
    // can have another speaker or series than its main document. A version is written back whole
    // (MongoDB replaces the version object, and SQLite takes no dotted keys), with its updatedAt,
    // so Payload still finds the latest version by it and the import still reads a recording's
    // history from it. Sorted by id, so the pages don't shift.
    for (let page = 1; ; page++) {
      const { docs: versions } = await req.payload.db.findVersions<Sermon>({
        collection: 'sermons',
        where: {
          and: [{ latest: { equals: true } }, { [`version.${field}`]: { equals: doc.id } }],
        },
        sort: 'id',
        limit: VERSION_PAGE,
        page,
        pagination: false,
        req,
      })
      for (const { id, version, updatedAt } of versions) {
        const searchText = await searchTextOf(version)
        if (searchText === version.searchText) continue
        await req.payload.db.updateVersion({
          collection: 'sermons',
          id,
          versionData: { version: { ...version, searchText }, updatedAt },
          returning: false,
          req,
        })
      }
      if (versions.length < VERSION_PAGE) break
    }
    return doc
  }
