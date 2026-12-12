import type { GlobalAfterChangeHook, GlobalBeforeOperationHook } from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

/** The published Resources page global is cached under this tag (see ../data) */
export const RESOURCES_PAGE_TAG = 'global_resources-page'

// Noted in req.context by noteDraftSave, read by revalidateResourcesPage
const DRAFT_SAVE = 'resourcesPage:draftSave'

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

/** Shows a publish (or an unpublish) on the Resources page at once. Drafts change nothing there. */
export const revalidateResourcesPage: GlobalAfterChangeHook = ({
  doc,
  req: { context, payload },
}) => {
  if (context.disableRevalidate || context[DRAFT_SAVE]) return doc
  payload.logger.info('Revalidating the Resources page')
  revalidateTag(RESOURCES_PAGE_TAG, { expire: 0 })
  revalidatePath('/resources')
  return doc
}
