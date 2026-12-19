import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionConfig,
} from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import type { Sermon } from '../../../payload-types'
import { sermonPath } from '../../../sermons/urls'
import { SERMONS_TAG, VOICES_TAG } from '../../../utilities/cacheTags'
import { liveBefore, savedOnlyADraft } from '../../../utilities/draftSaves'
import { buildSearchText } from './deriveSermonFields'

// The sermons and voices tags are expired at once rather than refreshed in the background, so a
// sermon just saved, or a speaker just corrected, shows on the next look, not the one after
export const expireVoices = () => revalidateTag(VOICES_TAG, { expire: 0 })

/**
 * Shows a publish, an unpublish or a new address at once. What the site showed until now is as
 * noteLiveState noted it before the save: previousDoc is a pending draft whenever there is one.
 */
export const revalidateSermon: CollectionAfterChangeHook<Sermon> = async ({
  doc,
  previousDoc,
  req,
}) => {
  const { payload, context } = req
  if (context.disableRevalidate) return doc
  const before = liveBefore(req, 'sermons', doc.id, previousDoc)
  // A draft of a published sermon: the site, and every cache of sermons, stay as they were
  if (await savedOnlyADraft({ collection: 'sermons', doc, before, req })) return doc

  if (doc._status === 'published') {
    const path = sermonPath(doc)

    payload.logger.info(`Revalidating sermon at path: ${path}`)

    revalidatePath(path)
    revalidateTag(SERMONS_TAG, { expire: 0 })
  }

  // If the sermon was published, its old address too
  if (before.published && (doc._status !== 'published' || before.slug !== doc.slug)) {
    revalidatePath(sermonPath(before))
    revalidateTag(SERMONS_TAG, { expire: 0 })
  }
  if (doc._status === 'published' || before.published) expireVoices()
  return doc
}

export const revalidateSermonDelete: CollectionAfterDeleteHook<Sermon> = ({
  doc,
  req: { context },
}) => {
  if (!context.disableRevalidate) {
    revalidatePath(sermonPath(doc))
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
    revalidateTag(SERMONS_TAG, { expire: 0 })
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
