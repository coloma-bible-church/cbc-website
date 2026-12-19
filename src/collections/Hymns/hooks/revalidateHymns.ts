import { expireTags, HYMNS_TAG } from '@/utilities/cacheTags'

// A hymn has no drafts: saving one puts it on the site, so it shows on the next load, and one
// deleted is gone from the next load
export const revalidateHymns = expireTags(HYMNS_TAG)

export const revalidateDeletedHymn = revalidateHymns
