// The tags that Next.js' data cache keeps the site's cached reads under. A save expires a tag
// (revalidateTag), and every cache under it is read afresh on the next look. Kept here, apart from
// Payload, so queries and collection hooks share one spelling without importing each other. The
// hook that expires them after a save (expireTags) is here too.
import { revalidateTag } from 'next/cache'

import type { Config } from '@/payload-types'

/**
 * Sermon, series and speaker pages, sermon lists, filters, published slugs and titles, the podcast
 * feed, the sermons sitemap, the voice references and the home page's latest sermon. Expired by a
 * sermon, speaker, series or recording change (revalidateSermon).
 */
export const SERMONS_TAG = 'sermons'

/**
 * Who preached which recording, for speaker suggestions and the speaker check (src/sermons/voice).
 * Expired at once rather than refreshed in the background, so a speaker just corrected shows in the
 * check on the next look, not the one after.
 */
export const VOICES_TAG = 'voices'

/**
 * The published pages in Pages, their addresses and the pages sitemap
 * (src/collections/Pages/queries.ts). Expired by a page's publish, unpublish or delete
 * (revalidatePage).
 */
export const PAGES_TAG = 'pages'

/** The newest hymns (src/hymns/queries.ts) */
export const HYMNS_TAG = 'hymns'

/** Lists of bulletins (src/bulletins/queries.ts); the collection expires it */
export const BULLETINS_TAG = 'bulletins'

/**
 * Cached pages that hold photos from Media filled in, with their alt text and focal point, are
 * also cached under this tag, so a changed photo shows on them: the home page, for one.
 */
export const MEDIA_TAG = 'media'

/**
 * The copy of the church's weekly services that the site saves from the calendar
 * (src/google/weeklyServices.ts), which pages show when Google can't be read. Expired when the
 * calendar refresh saves a new copy.
 */
export const WEEKLY_SERVICES_TAG = 'weekly-services'

/** A global's published copy is cached under this tag (getCachedGlobal, cachedPageGlobal) */
export const globalTag = (slug: keyof Config['globals']) => `global_${slug}` as const

/**
 * A hook that expires these tags after a save, or a delete: it fits a collection's afterChange
 * and afterDelete and a global's afterChange alike. Expired at once (expire: 0) rather than
 * refreshed in the background, so a save shows on the first look, not the one after. Nothing is
 * expired while revalidation is off (context.disableRevalidate): the sermon import and scripts run
 * outside the site turn it off, having no Next.js to tell.
 */
export const expireTags =
  (...tags: string[]) =>
  ({ doc, req: { context } }: { doc: unknown; req: { context: Record<string, unknown> } }) => {
    if (!context.disableRevalidate) for (const tag of tags) revalidateTag(tag, { expire: 0 })
    return doc
  }
