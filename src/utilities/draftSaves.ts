import type { CollectionBeforeChangeHook, PayloadRequest } from 'payload'

type Status = 'draft' | 'published' | null | undefined

type Collection = 'pages' | 'sermons'

/** What the site shows of a sermon or page: whether it's published, and at which address */
export type Live = { published: boolean; slug: string | null }

/**
 * What the site shows of a sermon or page now: the document itself, which Payload writes on a
 * publish or an unpublish and leaves alone on a draft save. Read within the request's transaction
 * (req), so it sees what a save in it wrote.
 */
export async function liveState(
  req: PayloadRequest,
  collection: Collection,
  id: number | string,
): Promise<Live> {
  const stored = await req.payload.db.findOne<{
    id: number | string
    _status?: Status
    slug?: string | null
  }>({
    collection,
    where: { id: { equals: id } },
    select: { _status: true, slug: true },
    req,
  })
  return { published: stored?._status === 'published', slug: stored?.slug ?? null }
}

const liveKey = (collection: string, id: unknown) => `live:${collection}:${id}`

/**
 * Notes, before a save of a sermon or page, what the site shows of it, for the hooks that run
 * after it (revalidatePage, revalidateSermon) and the guards that run after this one. Payload's
 * previousDoc can't tell them: it's the latest version, which is a pending draft whenever there is
 * one, so unpublishing a page with a draft pending, or restoring a version over it, would look
 * like a change to a page that was never on the site, at the draft's address. Restoring a version
 * runs these hooks too.
 */
export const noteLiveState: CollectionBeforeChangeHook = async ({
  collection,
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || originalDoc?.id == null) return data
  const which = collection.slug as Collection
  req.context[liveKey(which, originalDoc.id)] = await liveState(req, which, originalDoc.id)
  return data
}

/**
 * What the site showed of a sermon or page until this save, as noteLiveState noted it. Without a
 * note (a new document, or a hook run on its own), as `previousDoc` has it.
 */
export function liveBefore(
  req: PayloadRequest,
  collection: Collection,
  id: unknown,
  previousDoc?: { _status?: Status; slug?: string | null } | null,
): Live {
  const noted = req.context[liveKey(collection, id)] as Live | undefined
  return (
    noted ?? {
      published: previousDoc?._status === 'published',
      slug: previousDoc?.slug ?? null,
    }
  )
}

/**
 * Whether a save of a published sermon or page only wrote a draft, so the site shows it as it was.
 * Saving a draft, an autosave and restoring a version as a draft each write only a new version,
 * leaving the document itself, which the site reads, alone, and the save hands back a draft just
 * as an unpublish does. Asking for the document itself tells them apart: an unpublish (or
 * restoring a draft version, not as a draft) writes it.
 */
export async function savedOnlyADraft({
  collection,
  doc,
  before,
  req,
}: {
  collection: Collection
  doc: { id: number; _status?: Status }
  /** What the site showed until this save (liveBefore) */
  before: Live
  req: PayloadRequest
}): Promise<boolean> {
  // Only a save that seems to take a published document off the site needs the lookup
  if (!before.published || doc._status === 'published') return false
  return (await liveState(req, collection, doc.id)).published
}
