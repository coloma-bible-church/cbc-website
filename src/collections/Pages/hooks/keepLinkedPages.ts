import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  type PayloadRequest,
} from 'payload'

import { navLinks, pathOf } from '@/Header/navLinks'
import type { Page } from '@/payload-types'
import { liveBefore, liveState } from '@/utilities/draftSaves'

// What kind of save is under way, noted for keepLinkedPages by noteSaveKind
const SAVE_KIND = 'pages:saveKind'

type SaveKind = { draft: boolean; restoring: boolean }

/**
 * Notes whether a save, or a restore, is one of a draft. Only the operation is told: the hooks
 * that see the page aren't, and saving a draft of a published page looks the same to them as
 * unpublishing it.
 */
export const noteSaveKind: CollectionBeforeOperationHook<'pages'> = ({ args, operation, req }) => {
  if (operation === 'update' || operation === 'restoreVersion') {
    req.context[SAVE_KIND] = {
      draft: Boolean((args as { draft?: boolean }).draft),
      restoring: operation === 'restoreVersion',
    } satisfies SaveKind
  }
  return args
}

/** "“A”", "“A” and “B”", "“A”, “B” and “C”" */
const quoted = (labels: string[]) => {
  const all = labels.map((label) => `“${label}”`)
  return all.length > 1 ? `${all.slice(0, -1).join(', ')} and ${all.at(-1)}` : all[0]
}

/**
 * Turns away taking the page at `slug` off the site while the menu links to it: the menu, and the
 * footer, which shows the same links, would lead visitors nowhere. Names the links, so the editor
 * can change them first. A link counts with a part of the page (/missions#trips), or a query.
 */
async function refuseWhileLinked(req: PayloadRequest, slug: string) {
  const header = await req.payload.findGlobal({
    slug: 'header',
    depth: 0,
    overrideAccess: true,
    req,
  })
  const path = `/${slug}`
  // The links the site shows: one without its words or its address is left out
  const labels = navLinks(header.navItems)
    .filter(({ href }) => href.startsWith('/') && pathOf(href) === path)
    .map(({ label }) => label)
  if (!labels.length) return
  const one = labels.length === 1
  throw new APIError(
    `The menu ${one ? 'link' : 'links'} ${quoted(labels)} ${one ? 'goes' : 'go'} to ${path}. ` +
      `Change or remove ${one ? 'it' : 'them'} first, in Header > Menu links, or ` +
      `${one ? 'it’d' : 'they’d'} lead nowhere.`,
    409,
    undefined,
    true,
  )
}

/**
 * Turns away unpublishing a published page, or publishing it at another address, while the menu
 * links to it (refuseWhileLinked). Restoring a version, not as a draft, counts as either when it
 * does the same. Drafts and autosaves leave the site as it was, so they're never turned away:
 * an editor can try out a new address in a draft. Runs after noteLiveState, which notes what the
 * site shows of the page until now.
 */
export const keepLinkedPages: CollectionBeforeChangeHook<Page> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (operation !== 'update' || originalDoc?.id == null) return data
  const before = liveBefore(req, 'pages', originalDoc.id, originalDoc)
  if (!before.published || !before.slug) return data

  const kind = req.context[SAVE_KIND] as SaveKind | undefined
  // What the save leaves: a field it doesn't send stays as the latest version has it
  const status = data?._status ?? originalDoc._status
  const slug = data?.slug ?? originalDoc.slug
  // As Payload decides it: the draft flag saves only a draft unless the save publishes, and a
  // restore as a draft never publishes
  const onlyADraft = kind?.restoring ? kind.draft : Boolean(kind?.draft) && status !== 'published'
  if (onlyADraft) return data
  if (status === 'published' && slug === before.slug) return data

  await refuseWhileLinked(req, before.slug)
  return data
}

/** Turns away deleting a published page while the menu links to it (refuseWhileLinked) */
export const keepLinkedPagesOnDelete: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const live = await liveState(req, 'pages', id)
  if (live.published && live.slug) await refuseWhileLinked(req, live.slug)
}
