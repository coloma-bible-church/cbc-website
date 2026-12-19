// Next.js' data cache (unstable_cache), kept apart for each build of the site.
//
// During a deploy App Service keeps the old build running for some seconds after the new one has
// started, and both use the same cache folder (/home/site/wwwroot/.next/cache). An entry's key is its
// key parts and its function's source, which a build that changed something else (a default value,
// a helper) leaves as it was, so the new build read what the old one wrote: on 2026-12-17 the
// staging site's About page lost its service times to a copy of Site settings the old build cached
// 20 seconds into the new one, and in December 2026 the home page kept Site settings without its new
// short names the same way. Each build's keys now start with its own id, so a build only ever reads
// what it cached itself, and every deploy starts with an empty cache.
//
// Within one page's render, each cached read is made once (React's cache): a page, its metadata,
// the header and the footer often ask for the same thing, such as Site settings, and while the
// cache is empty (as after each deploy) every one of them would read the database.
import { unstable_cache } from 'next/cache'
import { cache } from 'react'

/** This build's id, which next.config.ts writes into the build; "dev" in development and tests */
export const CACHE_GENERATION = process.env.CACHE_GENERATION || 'dev'

/** unstable_cache, with this build's id in front of the key, read once per render */
export const cached: typeof unstable_cache = (callback, keyParts, options) =>
  cache(unstable_cache(callback, [CACHE_GENERATION, ...(keyParts ?? [])], options))
