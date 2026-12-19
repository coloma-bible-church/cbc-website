import { beforeEach, describe, expect, it, vi } from 'vitest'

import { Bulletins } from '@/collections/Bulletins'
import { Hymns } from '@/collections/Hymns'
import { Media } from '@/collections/Media'
import { revalidatePage } from '@/collections/Pages/hooks/revalidatePage'
import { revalidateFooter } from '@/Footer/hooks/revalidateFooter'
import { revalidateHeader } from '@/Header/hooks/revalidateHeader'
import {
  revalidateSermon,
  revalidateSermonDelete,
  revalidateSermonLists,
} from '@/collections/Sermons/hooks/revalidateSermon'
import { revalidateSiteSettings } from '@/SiteSettings/hooks/revalidateSiteSettings'
import {
  BULLETINS_TAG,
  expireTags,
  HYMNS_TAG,
  MEDIA_TAG,
  SERMONS_TAG,
  VOICES_TAG,
} from '@/utilities/cacheTags'
import { getCachedGlobal } from '@/utilities/getGlobals'

// Each cached function's options, by its key, so a test can see which tags it's kept under
const nextCache = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  revalidatePath: vi.fn(),
  cached: new Map<string, { tags?: string[] }>(),
}))
vi.mock('next/cache', () => ({
  revalidateTag: nextCache.revalidateTag,
  revalidatePath: nextCache.revalidatePath,
  unstable_cache: (fn: unknown, keyParts: string[], options: { tags?: string[] }) => {
    nextCache.cached.set(
      keyParts.slice(1).join(',') /* after the build's id (src/utilities/cache.ts) */,
      options,
    )
    return fn
  },
}))
// getCachedGlobal is only made here, never run
vi.mock('@payload-config', () => ({ default: {} }))

// What the hooks take from Payload's arguments
const req = { payload: { logger: { info: vi.fn() } }, context: {} }
// A save made with revalidation off, as the sermon import's are
const quiet = { ...req, context: { disableRevalidate: true } }
const run = (hook: unknown, args: Record<string, unknown>) =>
  (hook as (args: unknown) => unknown)({ doc: {}, req, ...args })
const expired = () => nextCache.revalidateTag.mock.calls.map(([tag]) => tag)

// A save shows on the first look: the old copy is never served while a new one is made
describe('what a save expires at once', () => {
  beforeEach(() => nextCache.revalidateTag.mockClear())

  it('the header and the footer', () => {
    run(revalidateHeader, {})
    run(revalidateFooter, {})
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_header', { expire: 0 })
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_footer', { expire: 0 })
  })

  it('the tag each cached global is kept under: the header, the footer and the settings', () => {
    for (const [slug, hook] of [
      ['header', revalidateHeader],
      ['footer', revalidateFooter],
      ['site-settings', revalidateSiteSettings],
    ] as const) {
      nextCache.revalidateTag.mockClear()
      getCachedGlobal(slug)
      const { tags } = nextCache.cached.get(`${slug},depth-0`) ?? {}
      expect(tags).toHaveLength(1)
      run(hook, {})
      expect(nextCache.revalidateTag).toHaveBeenCalledExactlyOnceWith(tags![0], { expire: 0 })
    }
  })

  it('sermons, when published, renamed or removed, and their speakers and series', async () => {
    await run(revalidateSermon, { doc: { _status: 'published', slug: 'a' } })
    await run(revalidateSermon, {
      doc: { _status: 'published', slug: 'b' },
      previousDoc: { _status: 'published', slug: 'a' },
    })
    run(revalidateSermonDelete, { doc: { slug: 'a' } })
    run(revalidateSermonLists, {})
    const sermonCalls = nextCache.revalidateTag.mock.calls.filter(([tag]) => tag === SERMONS_TAG)
    expect(sermonCalls).toHaveLength(5)
    for (const [, profile] of sermonCalls) expect(profile).toEqual({ expire: 0 })
  })

  it('sermon lists and the voice references, when a speaker, series or recording changes', () => {
    run(revalidateSermonLists, {})
    expect(nextCache.revalidateTag.mock.calls).toEqual([
      [SERMONS_TAG, { expire: 0 }],
      [VOICES_TAG, { expire: 0 }],
    ])
  })

  it('hymns and bulletins, when one is saved or deleted', () => {
    for (const [collection, tag] of [
      [Hymns, HYMNS_TAG],
      [Bulletins, BULLETINS_TAG],
    ] as const) {
      for (const hooks of [collection.hooks!.afterChange!, collection.hooks!.afterDelete!]) {
        nextCache.revalidateTag.mockClear()
        for (const hook of hooks) run(hook, {})
        expect(nextCache.revalidateTag).toHaveBeenCalledExactlyOnceWith(tag, { expire: 0 })
      }
    }
  })

  // Sermon lists and the voice references hold no photos, and a bulletin preview is saved in Media
  it('photos, when one is saved or deleted, without the sermon lists or the voice references', () => {
    for (const hooks of [Media.hooks!.afterChange!, Media.hooks!.afterDelete!]) {
      nextCache.revalidateTag.mockClear()
      for (const hook of hooks) run(hook, {})
      expect(nextCache.revalidateTag).toHaveBeenCalledExactlyOnceWith(MEDIA_TAG, { expire: 0 })
      expect(expired()).not.toContain(SERMONS_TAG)
      expect(expired()).not.toContain(VOICES_TAG)
    }
  })

  it('nothing, while revalidation is off', async () => {
    for (const hook of [
      revalidateHeader,
      revalidateFooter,
      revalidateSiteSettings,
      revalidateSermonLists,
      expireTags(HYMNS_TAG, BULLETINS_TAG),
    ]) {
      run(hook, { req: quiet })
    }
    for (const collection of [Media, Hymns, Bulletins]) {
      for (const hook of [...collection.hooks!.afterChange!, ...collection.hooks!.afterDelete!]) {
        run(hook, { req: quiet })
      }
    }
    // Not even looking up whether an unpublish was only a draft (this req can't)
    for (const hook of [revalidateSermon, revalidatePage]) {
      await run(hook, {
        req: quiet,
        doc: { id: 1, _status: 'draft', slug: 'a' },
        previousDoc: { _status: 'published', slug: 'a' },
      })
    }
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
  })
})

// Payload saves what an afterChange hook gives back, so a hook that only expires tags must give back
// the document it was given, whether or not revalidation is on
describe('a hook that expires tags', () => {
  it('hands back the document it was given, as it was', () => {
    const doc = { id: 1, title: 'Amazing Grace' }
    for (const hook of [
      expireTags(HYMNS_TAG, BULLETINS_TAG),
      revalidateHeader,
      revalidateSiteSettings,
      revalidateSermonLists,
      ...Hymns.hooks!.afterChange!,
      ...Bulletins.hooks!.afterChange!,
      ...Media.hooks!.afterChange!,
    ]) {
      for (const saveReq of [req, quiet]) expect(run(hook, { doc, req: saveReq })).toBe(doc)
    }
    expect(doc).toEqual({ id: 1, title: 'Amazing Grace' })
  })
})
