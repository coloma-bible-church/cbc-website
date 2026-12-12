/**
 * The first part of the addresses the site serves by itself (src/app). A page in Pages with one of
 * these as its address would never show: the site's own page wins. So Pages refuses them, and the
 * sitemap and the page list leave out any saved before.
 */
export const BUILT_IN_PAGE_SLUGS = [
  'about',
  'admin',
  'api',
  'bulletins',
  'contact',
  'events',
  'next',
  'posts',
  'resources',
  'search',
  'sermons',
] as const

/** Whether a Pages address (its slug) is taken by one of the site's own pages */
export const isBuiltInPageSlug = (slug: string | null | undefined): boolean =>
  typeof slug === 'string' &&
  (BUILT_IN_PAGE_SLUGS as readonly string[]).includes(slug.trim().toLowerCase())
