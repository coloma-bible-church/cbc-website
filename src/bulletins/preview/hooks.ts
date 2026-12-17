// The Bulletins collection's part in previews: a new PDF needs a new one, made just after the
// save has answered; a deleted bulletin's goes too.
import { after } from 'next/server'
import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
} from 'payload'

import { SKIP_ACTIVITY } from '@/activity/context'
import type { Bulletin } from '@/payload-types'

import { makeBulletinPreview, needsPreview, PREVIEW_SAVE } from './make'

/**
 * Runs `task` once the request has been answered, so it never slows the save or the snapshot.
 * Returns false, doing nothing, outside a request (a script, the tests): the backfill job does it
 * within a few minutes instead.
 */
export function afterResponse(task: () => Promise<unknown>): boolean {
  try {
    after(task)
    return true
  } catch {
    return false
  }
}

/** A new PDF (a new bulletin, or a file chosen for one) needs a new preview, tried at once */
export const markPreviewDue: CollectionBeforeChangeHook<Bulletin> = ({ data, operation, req }) => {
  if (operation === 'create' || req.file) {
    data.previewDue = true
    data.previewTries = 0
    data.previewRetryAt = null
  }
  return data
}

/**
 * Makes the preview after the save has answered: a few seconds later, pages show it. Not part of
 * the save, so a PDF that can't be drawn never stops one; the backfill job tries again later.
 */
export const schedulePreview: CollectionAfterChangeHook<Bulletin> = ({ doc, req }) => {
  if (!req.context[PREVIEW_SAVE] && needsPreview(doc)) {
    const { payload } = req
    afterResponse(() => makeBulletinPreview(payload, doc.id))
  }
  return doc
}

/**
 * Deletes a deleted bulletin's preview from Media, once the deletion is saved (inside it, a
 * failure would undo the deletion)
 */
export const deletePreview: CollectionAfterDeleteHook<Bulletin> = ({ doc, req }) => {
  const id = doc.preview && typeof doc.preview === 'object' ? doc.preview.id : doc.preview
  if (id) {
    const { payload } = req
    afterResponse(() =>
      payload
        .delete({ collection: 'media', id, context: { [SKIP_ACTIVITY]: true } })
        .catch((err) =>
          payload.logger.warn({ err, msg: `Couldn’t delete the preview of a deleted bulletin` }),
        ),
    )
  }
  return doc
}
