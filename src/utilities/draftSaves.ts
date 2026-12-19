import type { PayloadRequest } from 'payload'

type Status = 'draft' | 'published' | null | undefined

/**
 * Whether a save of a published sermon or page only wrote a draft, so the site shows it as it was.
 * Saving a draft, an autosave and restoring a version as a draft each write only a new version,
 * leaving the document itself, which the site reads, alone. Payload still passes the latest
 * version as the save's previousDoc, and until the first draft after a publish that version is the
 * published one, so the save looks like an unpublish. Asking for the document itself tells them
 * apart: an unpublish (or restoring a draft version, not as a draft) writes it.
 *
 * Read within the save's own transaction (req), so it sees what the save wrote.
 */
export async function savedOnlyADraft({
  collection,
  doc,
  previousDoc,
  req,
}: {
  collection: 'pages' | 'sermons'
  doc: { id: number; _status?: Status }
  previousDoc?: { _status?: Status } | null
  req: PayloadRequest
}): Promise<boolean> {
  // Only a save that seems to take a published document off the site needs the lookup
  if (previousDoc?._status !== 'published' || doc._status === 'published') return false
  const live = await req.payload.findByID({
    collection,
    id: doc.id,
    draft: false,
    depth: 0,
    select: { _status: true },
    overrideAccess: true,
    disableErrors: true,
    req,
  })
  return live?._status === 'published'
}
