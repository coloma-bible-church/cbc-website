import type { GlobalAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

import { globalTag } from '@/utilities/cacheTags'

export const revalidateFooter: GlobalAfterChangeHook = ({ doc, req: { payload, context } }) => {
  if (!context.disableRevalidate) {
    payload.logger.info(`Revalidating footer`)

    revalidateTag(globalTag('footer'), { expire: 0 })
  }

  return doc
}
