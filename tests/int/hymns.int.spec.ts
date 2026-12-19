// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { findNewestHymns } from '@/hymns/queries'
import { isYouTubeUrl, YOUTUBE_URL_ERROR, youtubeId } from '@/hymns/youtube'
import type { ActivityEntry, User } from '@/payload-types'
import { HYMNS_TAG } from '@/utilities/cacheTags'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  cached: [] as { keyParts: string[]; options: object }[],
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown, keyParts: string[], options: object) => {
    nextCache.cached.push({ keyParts, options })
    return fn
  },
  revalidatePath: vi.fn(),
  revalidateTag: nextCache.revalidateTag,
}))

describe('YouTube addresses', () => {
  it('are a video’s, however YouTube gives them', () => {
    for (const [url, id] of [
      ['https://www.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
      ['https://youtube.com/watch?v=dQw4w9WgXcQ&t=42s', 'dQw4w9WgXcQ'],
      ['https://www.youtube.com/watch?list=PL123&v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
      ['https://m.youtube.com/watch?v=dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
      ['https://music.youtube.com/watch?v=dQw4w9WgXcQ&si=abc', 'dQw4w9WgXcQ'],
      ['https://youtu.be/dQw4w9WgXcQ', 'dQw4w9WgXcQ'],
      ['https://youtu.be/dQw4w9WgXcQ?si=Xy-1_z', 'dQw4w9WgXcQ'],
      ['https://www.youtube.com/shorts/a1B2c3D4e5_', 'a1B2c3D4e5_'],
      ['  https://WWW.YouTube.com/watch?v=dQw4w9WgXcQ  ', 'dQw4w9WgXcQ'],
    ]) {
      expect(youtubeId(url), url).toBe(id)
      expect(isYouTubeUrl(url), url).toBe(true)
    }
  })

  it('aren’t anything else', () => {
    for (const url of [
      'http://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com/watch',
      'https://www.youtube.com/watch?v=short',
      'https://www.youtube.com/@colomabible',
      'https://www.youtube.com/playlist?list=PL123',
      'https://www.youtube.com.evil.example/watch?v=dQw4w9WgXcQ',
      'https://evil.example/watch?v=dQw4w9WgXcQ',
      'https://user@www.youtube.com/watch?v=dQw4w9WgXcQ',
      'youtube.com/watch?v=dQw4w9WgXcQ',
      'https://youtu.be/dQw4w9WgXcQ extra',
      'javascript:alert(1)',
      '',
      null,
    ]) {
      expect(youtubeId(url), String(url)).toBeNull()
      expect(isYouTubeUrl(url), String(url)).toBe(false)
    }
  })
})

describe('the Hymns collection', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('hymns'))
    // The first account is an admin; the editor is the second, with the Office role
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password: 'hymns-test-password', name: 'Ada Admin' },
    })
    editor = await payload.create({
      collection: 'users',
      data: {
        email: 'editor@example.test',
        password: 'hymns-test-password',
        name: 'Ed Editor',
        roles: ['office'],
      },
    })
  })

  afterAll(async () => {
    await stop?.()
  })

  const asEditor = () => ({ user: editor, overrideAccess: false }) as const
  const hymn = (title: string, introduced: string, youtubeUrl?: string) =>
    payload.create({
      collection: 'hymns',
      data: { title, introduced, youtubeUrl },
      context,
      ...asEditor(),
    })

  it('lists the three newest, by the day introduced, then the newest added', async () => {
    await hymn('Oldest', '2026-01-04')
    await hymn('Same Day, Added First', '2026-11-29')
    await hymn('Newest', '2026-12-06', 'https://youtu.be/dQw4w9WgXcQ')
    await hymn('Same Day, Added Second', '2026-11-29')
    await hymn('Older', '2026-10-04')

    const newest = await findNewestHymns(payload)
    expect(newest.map(({ title }) => title)).toEqual([
      'Newest',
      'Same Day, Added Second',
      'Same Day, Added First',
    ])
    expect(newest[0]).toEqual({
      id: expect.anything(),
      title: 'Newest',
      youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
    })
    expect((await findNewestHymns(payload, 10)).map(({ title }) => title)).toHaveLength(5)
  })

  it('keeps the day introduced as noon in Coloma, however it was picked', async () => {
    // The date picker sends noon UTC of the day picked; a script may send the bare day
    const picked = await hymn('Picked', '2026-12-13T12:00:00.000Z')
    const typed = await hymn('Typed', '2026-12-13')
    expect(picked.introduced).toBe('2026-12-13T17:00:00.000Z')
    expect(typed.introduced).toBe('2026-12-13T17:00:00.000Z')
    for (const { id } of [picked, typed]) {
      await payload.delete({ collection: 'hymns', id, context })
    }
  })

  it('starts with today as the day introduced', async () => {
    const added = await payload.create({
      collection: 'hymns',
      data: { title: 'Today’s Hymn' } as never,
      context,
      ...asEditor(),
    })
    expect(Date.now() - Date.parse(added.introduced)).toBeLessThan(36 * 60 * 60 * 1000)
    await payload.delete({ collection: 'hymns', id: added.id, context })
  })

  it('takes only a YouTube video’s address, saying how to write one', async () => {
    const error = (await hymn('Bad Link', '2026-12-06', 'https://example.com/hymn').then(
      () => null,
      (err: unknown) => err,
    )) as { data?: { errors?: { message: string; path: string }[] } } | null
    expect(error?.data?.errors).toEqual([
      expect.objectContaining({ message: YOUTUBE_URL_ERROR, path: 'youtubeUrl' }),
    ])
    // Trimmed, and empty is fine
    const trimmed = await hymn('Spaced', '2026-12-06', '  https://youtu.be/dQw4w9WgXcQ ')
    expect(trimmed.youtubeUrl).toBe('https://youtu.be/dQw4w9WgXcQ')
    const none = await hymn('No Link', '2026-12-06', '')
    expect(none.youtubeUrl ?? '').toBe('')
    for (const { id } of [trimmed, none]) {
      await payload.delete({ collection: 'hymns', id, context })
    }
  })

  it('can be read by anyone, and changed only by those with the Office role', async () => {
    const visitor = { overrideAccess: false } as const
    const { totalDocs } = await payload.find({ collection: 'hymns', ...visitor })
    expect(totalDocs).toBe(5)
    await expect(
      payload.create({
        collection: 'hymns',
        data: { title: 'Vandal', introduced: '2026-12-06' },
        ...visitor,
      }),
    ).rejects.toThrow()

    const rest = await handleEndpoints({
      config: payload.config,
      request: new Request('http://localhost/api/hymns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Vandal', introduced: '2026-12-06' }),
      }),
    })
    expect(rest.status).toBe(403)
  })

  it('refreshes the home page at once, and records who added one', async () => {
    nextCache.revalidateTag.mockClear()
    const added = await payload.create({
      collection: 'hymns',
      data: { title: 'Before the Throne of God Above', introduced: '2026-12-13' },
      ...asEditor(),
    })
    expect(nextCache.revalidateTag).toHaveBeenCalledWith(HYMNS_TAG, { expire: 0 })

    const { docs } = await payload.find({
      collection: 'activity',
      where: { itemType: { equals: 'hymns' } },
      sort: '-id',
      limit: 1,
    })
    expect(docs[0] as ActivityEntry).toMatchObject({
      action: 'created',
      itemType: 'hymns',
      title: 'Before the Throne of God Above',
      summary: 'Ed Editor (editor@example.test) created “Before the Throne of God Above” (Hymn)',
      who: 'Ed Editor (editor@example.test)',
    })

    nextCache.revalidateTag.mockClear()
    await payload.delete({ collection: 'hymns', id: added.id, ...asEditor() })
    expect(nextCache.revalidateTag).toHaveBeenCalledWith(HYMNS_TAG, { expire: 0 })
  })

  it('caches the newest under the hymns tag, for an hour at most', async () => {
    await import('@/hymns/queries')
    expect(nextCache.cached).toContainEqual({
      // After the build's id, which src/utilities/cache.ts puts first ("dev" in tests)
      keyParts: ['dev', 'newest-hymns'],
      options: { tags: [HYMNS_TAG], revalidate: 3600 },
    })
  })
})
