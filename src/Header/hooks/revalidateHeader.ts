import { expireTags, globalTag } from '@/utilities/cacheTags'

/** The header's links show in every page's header and footer */
export const revalidateHeader = expireTags(globalTag('header'))
