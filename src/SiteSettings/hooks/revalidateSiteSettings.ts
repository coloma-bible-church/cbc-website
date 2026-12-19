import { expireTags, globalTag } from '@/utilities/cacheTags'

/** Every page shows the settings (the footer does), so each shows the new ones */
export const revalidateSiteSettings = expireTags(globalTag('site-settings'))
