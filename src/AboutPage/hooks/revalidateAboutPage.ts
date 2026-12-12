import type { GlobalAfterChangeHook, GlobalBeforeOperationHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

/** The published About page global is cached under this tag (see ../data) */
export const ABOUT_PAGE_TAG = 'global_about-page'

// Noted in req.context by noteDraftSave, read by revalidateAboutPage
const DRAFT_SAVE = 'aboutPage:draftSave'

/**
 * Notes whether a save only keeps a draft (the live preview's autosaves, or Save draft), which
 * leaves the website as it was. Publishing and unpublishing both change it.
 */
export const noteDraftSave: GlobalBeforeOperationHook = ({ args, operation, req }) => {
  if (operation === 'update') {
    const { draft, data } = (args ?? {}) as { draft?: boolean; data?: { _status?: string } }
    req.context[DRAFT_SAVE] = Boolean(draft) && data?._status !== 'published'
  }
  return args
}

/** Shows a publish (or an unpublish) on the About page at once. Drafts change nothing there. */
export const revalidateAboutPage: GlobalAfterChangeHook = ({ doc, req: { context, payload } }) => {
  if (context.disableRevalidate || context[DRAFT_SAVE]) return doc
  payload.logger.info('Revalidating the About page')
  revalidateTag(ABOUT_PAGE_TAG, { expire: 0 })
  revalidatePath('/about')
  return doc
}
