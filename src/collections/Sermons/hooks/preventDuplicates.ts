import {
  ValidationError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeOperationHook,
  type PayloadRequest,
  type Where,
} from 'payload'

import type { Sermon } from '@/payload-types'
import {
  describeSermon,
  idOf,
  localDays,
  ONE_SERMON_SERVICES,
  sameId,
  sermonDay,
} from '@/sermons/duplicates'

/**
 * Pass `context: { [SKIP_DUPLICATE_CHECKS]: true }` to save a sermon without either check below.
 * Only scripts/import-sermons.ts and scripts/set-speakers.ts do, both through importContext in
 * src/sermons/importMapping.ts: the import mirrors the old site, duplicates and all, and editors
 * clean those up afterwards (see "Sermons" in docs/OPERATIONS.md). set-speakers writes as the
 * import does.
 */
export const SKIP_DUPLICATE_CHECKS = 'skipDuplicateChecks'

const RESTORING_AS_DRAFT = 'restoringAsDraft'

/**
 * Notes a version being restored as a draft. Payload runs beforeChange with the old version as it
 * was, still published if it was, and only makes it a draft afterwards.
 */
export const noteRestoreAsDraft: CollectionBeforeOperationHook<'sermons'> = ({
  args,
  operation,
  req,
}) => {
  if (operation === 'restoreVersion' && (args as { draft?: boolean }).draft) {
    req.context[RESTORING_AS_DRAFT] = true
  }
  return args
}

/** Another published sermon matching `where`, if there is one */
async function otherPublished(req: PayloadRequest, where: Where, id: Sermon['id'] | undefined) {
  // The sermons themselves, not their drafts: what the site shows
  const { docs } = await req.payload.find({
    collection: 'sermons',
    where: {
      and: [
        where,
        { _status: { equals: 'published' } },
        ...(id !== undefined ? [{ id: { not_equals: id } }] : []),
      ],
    },
    select: { title: true, date: true },
    depth: 0,
    limit: 1,
    pagination: false,
    overrideAccess: true,
    req,
  })
  return docs[0]
}

// Shown under the field in the admin
const invalid = (req: PayloadRequest, path: string, label: string, message: string) =>
  new ValidationError({ collection: 'sermons', errors: [{ path, label, message }], req }, req.t)

/**
 * Turns away a second published sermon with one recording, or for one morning or evening service.
 * Each check runs only when the save could make such a pair (the recording is set or changed, the
 * sermon is published, or a published sermon moves to another day or service), so duplicates that
 * are already there, like some the import brought, never stop an unrelated edit.
 *
 * It checks, then Payload saves, so two publishes in the same instant could both get through. At
 * this church's size that's unlikely, and the possible-duplicates note shows the pair afterwards.
 */
export const preventDuplicates: CollectionBeforeChangeHook<Sermon> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (req.context[SKIP_DUPLICATE_CHECKS]) return data
  // On an update, originalDoc is the latest version, which may be a draft
  const update = operation === 'update' && originalDoc ? originalDoc : undefined
  const sermon = { ...update, ...data }
  const publishing = sermon._status === 'published' && !req.context[RESTORING_AS_DRAFT]
  // A restored version that publishes nothing is checked when it's published, where the editor
  // sees why; the admin's Restore button only says there was a problem
  if (req.context.isRestoringVersion && !publishing) return data

  // What the site shows now, if the sermon is published: the latest version when that's the
  // published one; under a newer draft, the sermon itself, which keeps what was last published
  let live: Promise<Partial<Sermon> | undefined> | undefined
  const published = () =>
    (live ??= (async () => {
      if (!update || update._status === 'published') return update
      const doc = await req.payload.db.findOne<Sermon>({
        collection: 'sermons',
        where: { id: { equals: update.id } },
        select: { _status: true, date: true, service: true, audio: true },
        req,
      })
      return doc?._status === 'published' ? doc : undefined
    })())

  const audio = idOf(sermon.audio)
  if (
    audio !== undefined &&
    (!sameId(audio, update?.audio) || (publishing && !sameId(audio, (await published())?.audio)))
  ) {
    const other = await otherPublished(req, { audio: { equals: audio } }, update?.id)
    if (other) {
      throw invalid(
        req,
        'audio',
        'Audio',
        `This recording is already on ${describeSermon(other)}. A recording belongs to one ` +
          'sermon: upload this sermon’s own recording, or take it off that sermon first.',
      )
    }
  }

  const day = sermonDay(sermon.date)
  const { service } = sermon
  if (publishing && day && service && ONE_SERMON_SERVICES.includes(service)) {
    const before = await published()
    const sameDay = sermonDay(before?.date) === day
    if (!before || !sameDay || before.service !== service) {
      const other = await otherPublished(
        req,
        { and: [{ date: localDays(day, day) }, { service: { equals: service } }] },
        update?.id,
      )
      if (other) {
        // Point at what changed: the service, when the sermon was already published that day
        const [path, label] = before && sameDay ? ['service', 'Service'] : ['date', 'Date']
        throw invalid(
          req,
          path,
          label,
          `${describeSermon(other)} is already published for the ${service} service that day. ` +
            'Each morning and evening service has one sermon: if this is the same sermon, ' +
            'unpublish one of them; if not, check the date and service.',
        )
      }
    }
  }

  return data
}
