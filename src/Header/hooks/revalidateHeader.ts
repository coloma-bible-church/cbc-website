import type { GlobalAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

import { globalTag } from '@/utilities/cacheTags'

export const revalidateHeader: GlobalAfterChangeHook = ({ doc, req: { payload, context } }) => {
  if (!context.disableRevalidate) {
    payload.logger.info(`Revalidating header`)

    revalidateTag(globalTag('header'), { expire: 0 })
  }

  return doc
}
