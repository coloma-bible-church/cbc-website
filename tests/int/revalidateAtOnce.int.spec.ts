import { beforeEach, describe, expect, it, vi } from 'vitest'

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
import { MEDIA_TAG, SERMONS_TAG, VOICES_TAG } from '@/utilities/cacheTags'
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

  // Sermon lists and the voice references hold no photos, and a bulletin preview is saved in Media
  it('photos, without the sermon lists or the voice references', () => {
    for (const hook of [...Media.hooks!.afterChange!, ...Media.hooks!.afterDelete!]) run(hook, {})
    expect(nextCache.revalidateTag).toHaveBeenCalledWith(MEDIA_TAG, { expire: 0 })
    expect(expired()).not.toContain(SERMONS_TAG)
    expect(expired()).not.toContain(VOICES_TAG)
  })

  it('nothing, while revalidation is off', async () => {
    const quiet = { ...req, context: { disableRevalidate: true } }
    for (const hook of [revalidateHeader, revalidateFooter, revalidateSiteSettings]) {
      run(hook, { req: quiet })
    }
    for (const hook of Media.hooks!.afterChange!) run(hook, { req: quiet })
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
