import { beforeEach, describe, expect, it, vi } from 'vitest'

import { revalidateFooter } from '@/Footer/hooks/revalidateFooter'
import { revalidateHeader } from '@/Header/hooks/revalidateHeader'
import {
  revalidateSermon,
  revalidateSermonDelete,
  revalidateSermonLists,
  SERMONS_TAG,
} from '@/collections/Sermons/hooks/revalidateSermon'

const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  revalidateTag: nextCache.revalidateTag,
  revalidatePath: nextCache.revalidatePath,
  unstable_cache: (fn: unknown) => fn,
}))

// What the hooks take from Payload's arguments
const req = { payload: { logger: { info: vi.fn() } }, context: {} }
const run = (hook: unknown, args: Record<string, unknown>) =>
  (hook as (args: unknown) => unknown)({ doc: {}, req, ...args })

// A save shows on the first look: the old copy is never served while a new one is made
describe('what a save expires at once', () => {
  beforeEach(() => nextCache.revalidateTag.mockClear())

  it('the header and the footer', () => {
    run(revalidateHeader, {})
    run(revalidateFooter, {})
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_header', { expire: 0 })
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_footer', { expire: 0 })
  })

  it('sermons, when published, renamed or removed, and their speakers and series', () => {
    run(revalidateSermon, { doc: { _status: 'published', slug: 'a' } })
    run(revalidateSermon, {
      doc: { _status: 'published', slug: 'b' },
      previousDoc: { _status: 'published', slug: 'a' },
    })
    run(revalidateSermonDelete, { doc: { slug: 'a' } })
    run(revalidateSermonLists, {})
    const sermonCalls = nextCache.revalidateTag.mock.calls.filter(([tag]) => tag === SERMONS_TAG)
    expect(sermonCalls).toHaveLength(5)
    for (const [, profile] of sermonCalls) expect(profile).toEqual({ expire: 0 })
  })
})
