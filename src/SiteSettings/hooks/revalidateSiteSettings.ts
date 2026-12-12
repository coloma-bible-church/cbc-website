import type { GlobalAfterChangeHook } from 'payload'

import { revalidateTag } from 'next/cache'

/** Every page shows the settings (the footer does), so each shows the new ones */
export const revalidateSiteSettings: GlobalAfterChangeHook = ({
  doc,
  req: { payload, context },
}) => {
  if (!context.disableRevalidate) {
    payload.logger.info(`Revalidating site settings`)

    revalidateTag('global_site-settings', { expire: 0 })
  }

  return doc
}
