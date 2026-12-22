// What the fixed pages' globals (Home, About, Sermons, Resources, Contact) share: their admin
// scaffolding and "Search engines and sharing" tab, saving drafts without touching the website,
// showing a publish at once, never letting a restore take a page off the site, and reading the
// published page cached or a signed-in user's draft. Each page keeps its own fields, defaults and
// view model.
import {
  APIError,
  type GlobalAfterChangeHook,
  type GlobalBeforeOperationHook,
  type GlobalConfig,
  type Payload,
  type Tab,
  type TypedUser,
  type UploadField,
} from 'payload'

import { revalidatePath, revalidateTag } from 'next/cache'

import { editorsOf, hiddenUnlessReader, publishedOrReadersOf, readersOf } from '@/access/byRole'
import { canEdit } from '@/access/roles'
import { photo } from '@/fields/photo'
import { HERO_PHOTO_SIZE, withWidePhotoWarning } from '@/fields/warnings'
import type { Config } from '@/payload-types'
import { MENU_GROUPS } from './adminMenu'
import { globalTag, MEDIA_TAG } from './cacheTags'
import { draftOptions } from './drafts'
import { previewPath } from './generatePreviewPath'
import { payloadClient } from './payloadClient'
import { cached } from '@/utilities/cache'

export type PageSlug =
  'home-page' | 'about-page' | 'sermons-page' | 'resources-page' | 'contact-page'

/**
 * Drafts for the live preview (autosaving often enough to follow typing), and the last 50
 * versions. Read access is publishedOrReadersOf (src/access/byRole.ts): without it, anyone could
 * read an unpublished draft by asking for it (?draft=true).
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

/** Ends each fixed page's description in the admin */
export const RESTORE_HINT =
  'To go back to an older version, restore one marked Previously Published.'

/** Why restoring a Draft or Autosave of a published page is turned down (refuseDraftRestore) */
export const DRAFT_RESTORE_REFUSED =
  'That version is a draft, and restoring it would take the page off the website. Restore one ' +
  'marked Previously Published, or copy what you need from this draft into the form and publish.'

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
 * Turns down restoring a Draft or Autosave over a published page. Payload writes a restored
 * version, draft or not, over the global's own row, which is what visitors read, so the page
 * would leave the site (its read access shows visitors only a published one) until it was
 * published again. A page that isn't published may have any version restored, and a Previously
 * Published version always may. The hook must refuse rather than turn the restore into a draft
 * one: Payload reads its draft flag before the hooks run.
 */
export const refuseDraftRestore: GlobalBeforeOperationHook = async ({
  args,
  global,
  operation,
  overrideAccess,
  req,
}) => {
  if (operation !== 'restoreVersion') return args
  // Whether this account may restore at all is Payload's own check, which comes next
  if (!overrideAccess && !canEdit(req.user, global.slug as PageSlug)) return args
  const { id, draft } = (args ?? {}) as { id?: number | string; draft?: boolean }
  const live = (await req.payload.db.findGlobal({ slug: global.slug, req })) as {
    _status?: string
  } | null
  if (live?._status !== 'published') return args
  let restored: string | undefined = draft ? 'draft' : undefined
  if (!restored && id != null) {
    const { docs } = await req.payload.db.findGlobalVersions({
      global: global.slug,
      where: { id: { equals: id } },
      limit: 1,
      req,
    })
    restored = (docs[0]?.version as { _status?: string } | undefined)?._status
  }
  if (restored === 'draft') throw new APIError(DRAFT_RESTORE_REFUSED, 400)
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
    // The hook is only given to the page globals
    revalidateTag(globalTag(global.slug as PageSlug), { expire: 0 })
    revalidatePath(path)
    return doc
  }

/**
 * What every fixed page's global has besides its label and fields: who sees, reads and changes it
 * (src/access/byRole.ts), its place in the admin menu's Website group, its live preview of `path`,
 * drafts and versions, its hooks, and its description in the admin, which ends with how to go back
 * to an older version.
 */
export function pageGlobalBase(slug: PageSlug, path: `/${string}`, description: string) {
  const preview = () => previewPath(path)
  return {
    slug,
    admin: {
      hidden: hiddenUnlessReader(slug),
      group: MENU_GROUPS.website,
      description: `${description} ${RESTORE_HINT}`,
      livePreview: { url: preview },
      preview,
      // These pages are always on the website, so their menu has no Unpublish
      components: {
        elements: { UnpublishButton: '@/components/FixedPageNote#FixedPageNote' },
      },
    },
    access: {
      read: publishedOrReadersOf(slug),
      readVersions: readersOf(slug),
      update: editorsOf(slug),
    },
    versions: PAGE_VERSIONS,
    hooks: {
      beforeOperation: [noteDraftSave, refuseDraftRestore],
      afterChange: [revalidatePageGlobal(path)],
    },
  } satisfies Omit<GlobalConfig, 'fields'>
}

/**
 * The photo at the top of each fixed page, under its heading in "Top of the page", which warns
 * when the photo chosen doesn't suit the wide band there
 */
export const heroPhoto = (band: 'full' | 'short' = 'full'): UploadField =>
  withWidePhotoWarning(
    photo({
      name: 'photo',
      label: 'Photo',
      cropped: true,
      description:
        `Optional. A wide photo, ${HERO_PHOTO_SIZE}. It’s darkened with navy so the words ` +
        'stand out. Leave empty to use the built-in photo.',
    }),
    band,
  )

/**
 * The "Search engines and sharing" tab, worded alike on every fixed page. `pageName` is the page
 * as the help names it ("About page"). `fallback` is what search results show while the
 * description is empty: the sentence itself, quoted in the help, or `{ made }`, how one is made.
 */
export function metaTab({
  pageName,
  fallback,
}: {
  pageName: string
  fallback: string | { made: string }
}): Tab {
  const leftEmpty = typeof fallback === 'string' ? `“${fallback}”` : `${fallback.made}.`
  return {
    name: 'meta',
    label: 'Search engines and sharing',
    description: `What search results and shared links show for the ${pageName}.`,
    fields: [
      {
        name: 'description',
        type: 'textarea',
        label: 'Description',
        maxLength: 160,
        admin: {
          description:
            'Optional. What search results and shared links show under the page’s title. ' +
            `Leave empty to use ${leftEmpty}`,
        },
      },
      photo({
        name: 'image',
        label: 'Picture for shared links',
        description:
          `Optional. Shown when someone shares the ${pageName}. Leave empty to use the site’s ` +
          'usual picture.',
      }),
    ],
  }
}

/**
 * A page global: what's published or, for a signed-in user previewing, their latest draft. Never
 * published, it's `{}` for visitors: its read access only lets them see a published one.
 */
export function findPageGlobal<S extends PageSlug>(
  payload: Payload,
  slug: S,
  user: TypedUser | null = null,
): Promise<Partial<Config['globals'][S]>> {
  return payload.findGlobal({ slug, depth: 1, ...draftOptions(user, slug) }) as Promise<
    Partial<Config['globals'][S]>
  >
}

/** The published global, cached until it's published again or Media changes, or for an hour */
export const cachedPageGlobal = <S extends PageSlug>(slug: S) =>
  cached(async () => findPageGlobal(await payloadClient(), slug), [`page-global:${slug}`], {
    tags: [globalTag(slug), MEDIA_TAG],
    revalidate: 3600,
  })
