import { APIError, type CollectionBeforeDeleteHook, type PayloadRequest, type Where } from 'payload'

import type { Sermon } from '@/payload-types'
import { describeSermon } from '@/sermons/duplicates'

type SermonLink = 'speaker' | 'series' | 'audio'

const SHOWN = 3

/**
 * Sermons that `field` links to `id`: as the site shows them, and as their latest versions have
 * them, so an unpublished draft counts too. Up to SHOWN of them, and whether there are more.
 */
async function sermonsUsing(req: PayloadRequest, field: SermonLink, id: unknown) {
  const where: Where = { [field]: { equals: id } }
  const found = new Map<string, Pick<Sermon, 'title' | 'date'>>()
  let more = false
  // One after the other: queries in parallel on one request's transaction can trip SQLite
  for (const draft of [false, true]) {
    const { docs, totalDocs } = await req.payload.find({
      collection: 'sermons',
      // A sermon's own record counts only while it's published. Saving a draft writes only a
      // version, so an unpublished sermon's record can be behind it; its latest version decides.
      where: draft ? where : { and: [where, { _status: { equals: 'published' } }] },
      draft,
      select: { title: true, date: true },
      depth: 0,
      limit: SHOWN,
      overrideAccess: true,
      req,
    })
    for (const doc of docs) found.set(String(doc.id), doc)
    more ||= totalDocs > SHOWN
  }
  const sermons = [...found.values()].slice(0, SHOWN)
  return { sermons, more: more || found.size > SHOWN }
}

/**
 * Turns away deleting a speaker, series or recording while a sermon still uses it, drafts
 * included: deleting it would quietly take it off them. The old site lost the preacher of hundreds
 * of sermons that way, when an account was removed. Take it off the sermons, or give them another,
 * first, publishing the change on a published sermon. Older versions don't count, so restoring
 * one may bring back a link to something deleted since.
 */
export const keepWhatSermonsUse =
  (field: SermonLink, what: string): CollectionBeforeDeleteHook =>
  async ({ id, req }) => {
    const { sermons, more } = await sermonsUsing(req, field, id)
    if (!sermons.length) return
    const named = sermons.map(describeSermon).join(', ') + (more ? ' and others' : '')
    const one = sermons.length === 1 && !more
    throw new APIError(
      `This ${what} is on ${named}. Take it off ${one ? 'that sermon' : 'those sermons'}, or ` +
        `give ${one ? 'it' : 'them'} another ${what}, before deleting it. On a published ` +
        'sermon, publish the change.',
      409,
      undefined,
      true,
    )
  }
