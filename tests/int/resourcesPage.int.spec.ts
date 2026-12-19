// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActivityEntry, ResourcesPage as ResourcesPageDoc, User } from '@/payload-types'
import { bulletinPreview } from '../helpers/bulletinPreview'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

import { ResourcesPage } from '@/ResourcesPage/config'
import {
  toResourcesBulletins,
  toResourcesContent,
  toResourcesHymns,
  withResourcesDefaults,
} from '@/ResourcesPage/data'
import { RESOURCES_DEFAULTS } from '@/ResourcesPage/defaults'
import { DRAFT_RESTORE_REFUSED } from '@/utilities/pageGlobal'
import { PHOTO_CREDITS } from '@/ResourcesPage/images/credits'
import { youtubeEmbedUrl, youtubeThumbnailUrl } from '@/hymns/youtube'

const image = { src: '/hero.jpg', width: 2400, height: 1600 }

describe('the Resources page global', () => {
  it('is the resources-page global with drafts and four tabs', () => {
    expect(ResourcesPage.slug).toBe('resources-page')
    expect(ResourcesPage.versions).toMatchObject({ drafts: { autosave: { interval: 100 } } })
    const tabs = ResourcesPage.fields[0]
    if (tabs.type !== 'tabs') throw new Error('expected tabs')
    expect(tabs.tabs.map((tab) => ('name' in tab ? tab.name : ''))).toEqual([
      'hero',
      'hymns',
      'bulletins',
      'meta',
    ])
  })

  it('lets visitors read only what is published', () => {
    const read = ResourcesPage.access!.read as (args: unknown) => unknown
    // Drafts too for those whose roles read them; an account with no role, like a visitor
    expect(read({ req: { user: { id: 1, roles: ['pages'] } } })).toBe(true)
    expect(read({ req: { user: { id: 2, roles: ['reviewer'] } } })).toBe(true)
    expect(read({ req: { user: { id: 3, roles: [] } } })).toEqual({
      _status: { equals: 'published' },
    })
    expect(read({ req: { user: null } })).toEqual({ _status: { equals: 'published' } })
  })

  it('starts with the agreed words', () => {
    expect(RESOURCES_DEFAULTS).toEqual({
      hero: { heading: 'Resources' },
      hymns: { heading: 'New Hymns' },
      bulletins: { heading: 'Latest Bulletins' },
    })
  })

  it('gives the defaults whole until it was ever saved, and what was saved as it is', () => {
    expect(withResourcesDefaults({})).toBe(withResourcesDefaults(null))
    expect(withResourcesDefaults({}).hero).toEqual({ heading: 'Resources' })
    const saved = withResourcesDefaults({
      updatedAt: '2026-12-12T00:00:00.000Z',
      hero: { heading: 'Helps' },
      hymns: { heading: 'Songs' },
      bulletins: { heading: 'Papers' },
    } as never)
    expect(saved.hero.heading).toBe('Helps')
  })
})

describe('what the page shows', () => {
  it('turns hymns into a video only for a YouTube link', () => {
    const result = toResourcesHymns([
      { id: 1, title: 'A', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
      { id: 2, title: 'B', youtubeUrl: 'https://example.com/x' },
      { id: 3, title: 'C', youtubeUrl: null },
    ])
    expect(result[0].video).toEqual({
      id: 'dQw4w9WgXcQ',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    })
    expect(result[1]).toEqual({ title: 'B' })
    expect(result[2]).toEqual({ title: 'C' })
  })

  it('shows hymn titles with curly apostrophes and quotes, as everywhere on the site', () => {
    const result = toResourcesHymns([
      {
        id: 1,
        title: "'Tis So Sweet to Trust in Jesus",
        youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ',
      },
      { id: 2, title: `"It Is Well"`, youtubeUrl: null },
    ])
    expect(result.map(({ title }) => title)).toEqual([
      '’Tis So Sweet to Trust in Jesus',
      '“It Is Well”',
    ])
  })

  it('links bulletins to their PDFs, leaving out one without', () => {
    const base = { id: 1, sunday: '2026-12-13', filesize: null }
    const preview = bulletinPreview(1035)
    expect(
      toResourcesBulletins([
        { ...base, title: 'Sunday, December 13, 2026', url: '/bulletins/2026-12-13.pdf', preview },
        { ...base, id: 2, title: 'Sunday, December 6, 2026', url: '' },
      ]),
    ).toEqual([
      {
        title: 'Sunday, December 13, 2026',
        sunday: '2026-12-13',
        href: '/bulletins/2026-12-13.pdf',
        preview,
      },
    ])
  })

  it('uses the built-in photo unless one was chosen', () => {
    const content = toResourcesContent({
      page: withResourcesDefaults(null),
      hymns: [],
      bulletins: [],
      photos: { hero: { image, alt: '' } },
    })
    expect(content.hero.photo.image).toBe(image)
    expect(content.hymns.heading).toBe('New Hymns')
  })

  it('gives its headings curly quotes, as the site shows words', () => {
    const content = toResourcesContent({
      page: {
        ...withResourcesDefaults(null),
        hero: { heading: "God's Gifts" },
        hymns: { heading: "Hymns We're Learning" },
        bulletins: { heading: "This Month's Bulletins" },
      },
      hymns: [],
      bulletins: [],
      photos: { hero: { image, alt: '' } },
    })
    expect([content.hero, content.hymns, content.bulletins].map(({ heading }) => heading)).toEqual([
      'God’s Gifts',
      'Hymns We’re Learning',
      'This Month’s Bulletins',
    ])
  })
})

describe('YouTube addresses', () => {
  it('only builds addresses from a well-formed id', () => {
    expect(youtubeThumbnailUrl('dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    )
    expect(youtubeThumbnailUrl('../../x')).toBeNull()
    expect(youtubeEmbedUrl('dQw4w9WgXcQ')).toMatch(
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/,
    )
    expect(youtubeEmbedUrl('short')).toBeNull()
  })
})

describe('Resources page photos', () => {
  const dir = path.resolve(process.cwd(), 'src/ResourcesPage/images')
  const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

  it('has a complete credit for every photo, and none for a missing one', () => {
    expect(Object.keys(PHOTO_CREDITS).sort()).toEqual([...files].sort())
    for (const file of files) {
      const credit = (
        PHOTO_CREDITS as Record<string, (typeof PHOTO_CREDITS)[keyof typeof PHOTO_CREDITS]>
      )[file]
      expect(credit.photographer).not.toBe('')
      expect(credit.pageUrl).toMatch(/^https:\/\/www\.pexels\.com\/photo\//)
      expect(credit.license).toBe('Pexels License')
      expect(credit.downloaded).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
})

describe('the route', () => {
  it('exists, and so does the page its button goes to', () => {
    expect(existsSync(path.resolve(process.cwd(), 'src/app/(frontend)/resources/page.tsx'))).toBe(
      true,
    )
    expect(existsSync(path.resolve(process.cwd(), 'src/app/(frontend)/bulletins/page.tsx'))).toBe(
      true,
    )
    // pageMetadata adds "| Coloma Bible Church" (tests/int/pageMetadata.int.spec.ts)
    expect(
      readFileSync(path.resolve(process.cwd(), 'src/app/(frontend)/resources/page.tsx'), 'utf8'),
    ).toContain("title: 'Resources'")
  })
})

describe('the Resources page global on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let data: typeof import('@/ResourcesPage/data')
  const password = 'resources-page-test-password'
  const photos = { hero: { image, alt: '' } }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('resources-page'))
    // The first account is an admin; the editor is the second, with the Pages role
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password, name: 'Ada Admin' },
    })
    editor = await payload.create({
      collection: 'users',
      data: { email: 'editor@example.test', password, name: 'Ed Editor', roles: ['pages'] },
    })
    token = (
      await payload.login({ collection: 'users', data: { email: 'editor@example.test', password } })
    ).token!
    // Loaded once Payload has its database: it reads the config as it loads
    data = await import('@/ResourcesPage/data')
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    nextCache.revalidateTag.mockClear()
    nextCache.revalidatePath.mockClear()
  })

  const api = (path: string, init: RequestInit = {}, signedIn = false) =>
    handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api${path}`, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(signedIn ? { Authorization: `JWT ${token}` } : {}),
        },
      }),
    })

  const asEditor = () => ({ user: editor, overrideAccess: false }) as const
  const publish = (doc: Partial<ResourcesPageDoc>) =>
    payload.updateGlobal({
      slug: 'resources-page',
      data: { ...doc, _status: 'published' },
      ...asEditor(),
    })
  const saveDraft = (doc: Partial<ResourcesPageDoc>) =>
    payload.updateGlobal({ slug: 'resources-page', data: doc, draft: true, ...asEditor() })
  const read = (draft = false, user: User | null = null) =>
    payload.findGlobal({ slug: 'resources-page', draft, overrideAccess: false, user })
  const newestEntry = async () =>
    (
      await payload.find({
        collection: 'activity',
        where: { itemType: { equals: 'resources-page' } },
        sort: '-id',
        limit: 1,
        depth: 0,
      })
    ).docs[0] as ActivityEntry | undefined
  const entryCount = async () =>
    (
      await payload.count({
        collection: 'activity',
        where: { itemType: { equals: 'resources-page' } },
      })
    ).totalDocs

  // Run first: nothing is saved yet
  it('shows visitors the defaults until it is first published', async () => {
    const visitor = await read()
    expect(visitor.updatedAt).toBeUndefined()
    expect(visitor.hero).toBeUndefined()
    expect(data.withResourcesDefaults(visitor)).toEqual(RESOURCES_DEFAULTS)
    const content = await data.getResourcesContent({ photos })
    expect(content.hero.heading).toBe('Resources')
    expect(content.hymns).toEqual({ heading: 'New Hymns', hymns: [] })
    expect(content.bulletins).toEqual({ heading: 'Latest Bulletins', bulletins: [] })
  })

  it('shows the three newest hymns and bulletins, newest first', async () => {
    for (const [n, day] of [1, 2, 3, 4].entries()) {
      await payload.create({
        collection: 'hymns',
        data: {
          title: `Hymn ${day}`,
          introduced: `2026-11-0${day}T12:00:00.000Z`,
          youtubeUrl: n % 2 ? 'https://youtu.be/dQw4w9WgXcQ' : null,
        },
      })
    }
    const now = new Date().toISOString()
    for (const day of ['2026-11-22', '2026-11-29', '2026-12-06', '2026-12-13']) {
      await payload.db.create({
        collection: 'bulletins',
        data: {
          sunday: `${day}T17:00:00.000Z`,
          title: `Bulletin ${day}`,
          source: 'uploaded',
          filename: `bulletin-${day}.pdf`,
          mimeType: 'application/pdf',
          createdAt: now,
          updatedAt: now,
        },
      })
    }
    const content = await data.getResourcesContent({ photos })
    expect(content.hymns.hymns.map(({ title }) => title)).toEqual(['Hymn 4', 'Hymn 3', 'Hymn 2'])
    expect(content.hymns.hymns.map(({ video }) => Boolean(video))).toEqual([true, false, true])
    expect(content.bulletins.bulletins).toEqual([
      {
        title: 'Bulletin 2026-12-13',
        sunday: '2026-12-13',
        href: '/bulletins/2026-12-13.pdf',
        preview: null,
      },
      {
        title: 'Bulletin 2026-12-06',
        sunday: '2026-12-06',
        href: '/bulletins/2026-12-06.pdf',
        preview: null,
      },
      {
        title: 'Bulletin 2026-11-29',
        sunday: '2026-11-29',
        href: '/bulletins/2026-11-29.pdf',
        preview: null,
      },
    ])
  })

  it('publishes for everyone, refreshes the Resources page at once, and records it', async () => {
    await publish({ hero: { heading: 'Version A' } })
    expect((await read()).hero?.heading).toBe('Version A')
    // The rest is the defaults, filled in by the admin
    expect((await read()).hymns?.heading).toBe('New Hymns')
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_resources-page', { expire: 0 })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/resources')
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      itemType: 'resources-page',
      title: 'Resources page',
      who: 'Ed Editor (editor@example.test)',
      audience: 'editors',
    })
    expect((await data.getResourcesContent({ photos })).hero.heading).toBe('Version A')
  })

  it('keeps a draft to those whose roles read it, and leaves the site as it was', async () => {
    const before = await entryCount()
    await saveDraft({ hero: { heading: 'Version B' } })
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect(nextCache.revalidatePath).not.toHaveBeenCalled()

    expect((await read()).hero?.heading).toBe('Version A')
    expect((await read(true)).hero?.heading).toBe('Version A')
    const rest = await api('/globals/resources-page?draft=true')
    expect(((await rest.json()) as ResourcesPageDoc).hero?.heading).toBe('Version A')
    expect((await read(true, editor)).hero?.heading).toBe('Version B')
    expect((await data.findResourcesPage(payload, editor)).hero?.heading).toBe('Version B')
    expect((await data.getResourcesContent({ photos })).hero.heading).toBe('Version A')
    expect((await data.getResourcesContent({ photos, previewUser: editor })).hero.heading).toBe(
      'Version B',
    )
    expect(await entryCount()).toBe(before + 1)
    expect(await newestEntry()).toMatchObject({ action: 'savedDraft' })
  })

  it('doesn’t record the live preview’s autosaves', async () => {
    const before = await entryCount()
    const autosave = await api(
      '/globals/resources-page?draft=true&autosave=true',
      { method: 'POST', body: JSON.stringify({ hymns: { heading: 'Typing…' } }) },
      true,
    )
    expect(autosave.status).toBe(200)
    expect(await entryCount()).toBe(before)
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect((await read(true, editor)).hymns?.heading).toBe('Typing…')
    expect((await read()).hymns?.heading).toBe('New Hymns')
  })

  it('can be changed only by those with the Pages role', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'resources-page',
        data: { hero: { heading: 'Vandalized' } },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const rest = await api('/globals/resources-page', {
      method: 'POST',
      body: JSON.stringify({ hero: { heading: 'Vandalized' } }),
    })
    expect(rest.status).toBe(403)
  })

  it('can be unpublished, which puts the defaults back on the site', async () => {
    const unpublish = await api(
      '/globals/resources-page',
      { method: 'POST', body: JSON.stringify({ _status: 'draft' }) },
      true,
    )
    expect(unpublish.status).toBe(200)
    expect(await newestEntry()).toMatchObject({ action: 'unpublished', title: 'Resources page' })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/resources')
    expect(data.withResourcesDefaults(await data.getResourcesPage())).toEqual(RESOURCES_DEFAULTS)
  })

  it('records restoring an earlier version; a draft can’t be restored over the published page', async () => {
    const versionOf = async (heading: string, status: 'draft' | 'published') =>
      (
        await payload.findGlobalVersions({
          slug: 'resources-page',
          where: {
            'version.hero.heading': { equals: heading },
            'version._status': { equals: status },
          },
          sort: '-updatedAt',
          limit: 1,
        })
      ).docs[0].id
    await publish({ hero: { heading: 'Version C' } })
    nextCache.revalidatePath.mockClear()

    await payload.restoreGlobalVersion({
      slug: 'resources-page',
      id: await versionOf('Version A', 'published'),
      ...asEditor(),
    })
    expect((await read()).hero?.heading).toBe('Version A')
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/resources')
    expect(await newestEntry()).toMatchObject({
      action: 'restored',
      title: 'Resources page',
      changedFields: expect.arrayContaining(['hero']),
    })

    // It would take the page off the site (tests/int/pageGlobalRestore.int.spec.ts)
    await expect(
      payload.restoreGlobalVersion({
        slug: 'resources-page',
        id: await versionOf('Version B', 'draft'),
        ...asEditor(),
      }),
    ).rejects.toThrow(DRAFT_RESTORE_REFUSED)
    expect((await read()).hero?.heading).toBe('Version A')
    expect(await newestEntry()).toMatchObject({ action: 'restored' })
  })
})
