// What the fixed pages' globals (Home, About, Resources, Contact) share: saving drafts without
// touching the website, showing a publish at once, and reading the published page cached or a
// signed-in user's draft. Each page keeps its own fields, defaults and view model.
import type {
  GlobalAfterChangeHook,
  GlobalBeforeOperationHook,
  GlobalConfig,
  Payload,
  TypedUser,
} from 'payload'

import { revalidatePath, revalidateTag, unstable_cache } from 'next/cache'

import { MEDIA_TAG } from '@/collections/Media'
import type { Config } from '@/payload-types'
import { draftOptions } from './drafts'
import { payloadClient } from './payloadClient'

/**
 * Drafts for the live preview (autosaving often enough to follow typing), and the last 50
 * versions. Read access is authenticatedOrPublished (src/access): without it, anyone could read an
 * unpublished draft by asking for it (?draft=true).
 */
export const PAGE_VERSIONS = {
  drafts: {
    autosave: {
      // Often enough for the live preview to follow typing
      interval: 100,
    },
  },
  max: 50,
} as const satisfies GlobalConfig['versions']

/** A page global's published copy is cached under this tag */
export const pageTag = (slug: string) => `global_${slug}`

/**
 * Notes whether a save only keeps a draft (the live preview's autosaves, or Save draft), which
 * leaves the website as it was. Publishing and unpublishing both change it. Read by
 * revalidatePageGlobal through req.context.
 */
export const noteDraftSave: GlobalBeforeOperationHook = ({ args, global, operation, req }) => {
  if (operation === 'update') {
    const { draft, data } = (args ?? {}) as { draft?: boolean; data?: { _status?: string } }
    req.context[`${global.slug}:draftSave`] = Boolean(draft) && data?._status !== 'published'
  }
  return args
}

/**
 * Shows a publish (or an unpublish) of a page at `path` at once: an editor who publishes and opens
 * the site sees the change on the first load. Drafts change nothing there: the preview reads them
 * uncached.
 */
export const revalidatePageGlobal =
  (path: `/${string}`): GlobalAfterChangeHook =>
  ({ doc, global, req: { context, payload } }) => {
    if (context.disableRevalidate || context[`${global.slug}:draftSave`]) return doc
    payload.logger.info(`Revalidating ${global.slug}`)
    revalidateTag(pageTag(global.slug), { expire: 0 })
    revalidatePath(path)
    return doc
  }

type PageSlug = 'home-page' | 'about-page' | 'resources-page' | 'contact-page'

/**
 * A page global: what's published or, for a signed-in user previewing, their latest draft. Never
 * published, it's `{}` for visitors: its read access only lets them see a published one.
 */
export function findPageGlobal<S extends PageSlug>(
  payload: Payload,
  slug: S,
  user: TypedUser | null = null,
): Promise<Partial<Config['globals'][S]>> {
  return payload.findGlobal({ slug, depth: 1, ...draftOptions(user) }) as Promise<
    Partial<Config['globals'][S]>
  >
}

/** The published global, cached until it's published again or Media changes, or for an hour */
export const cachedPageGlobal = <S extends PageSlug>(slug: S) =>
  unstable_cache(async () => findPageGlobal(await payloadClient(), slug), [`page-global:${slug}`], {
    tags: [pageTag(slug), MEDIA_TAG],
    revalidate: 3600,
  })
