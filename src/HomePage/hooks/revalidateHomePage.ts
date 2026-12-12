import type { GlobalAfterChangeHook, GlobalBeforeOperationHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

/** The published Home page global is cached under this tag (see ../data) */
export const HOME_PAGE_TAG = 'global_home-page'

// Noted in req.context by noteDraftSave, read by revalidateHomePage
const DRAFT_SAVE = 'homePage:draftSave'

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

/**
 * Shows a publish (or an unpublish) on the home page at once: an editor who publishes and opens the
 * site sees the change on the first load. Drafts change nothing there: the preview reads them
 * uncached.
 */
export const revalidateHomePage: GlobalAfterChangeHook = ({ doc, req: { context, payload } }) => {
  if (context.disableRevalidate || context[DRAFT_SAVE]) return doc
  payload.logger.info('Revalidating the home page')
  revalidateTag(HOME_PAGE_TAG, { expire: 0 })
  revalidatePath('/')
  return doc
}
