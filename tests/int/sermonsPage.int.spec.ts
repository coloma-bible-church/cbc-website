// @vitest-environment node
import { readdirSync } from 'node:fs'
import path from 'node:path'
import { handleEndpoints, type Payload } from 'payload'
import type { ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ActivityEntry, Media, SermonsPage as SermonsPageDoc, User } from '@/payload-types'
import { kebab, sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

// The route renders here without a request or Next.js' router. Draft mode is off unless a test
// turns it on, with the headers a signed-in editor's browser would send.
const request = vi.hoisted(() => ({ draft: false, headers: new Headers() }))
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: request.draft }),
  headers: async () => request.headers,
}))
// The live preview needs Payload's admin; here it only marks where it would be
vi.mock('@/components/LivePreviewListener', async () => {
  const { createElement } = await import('react')
  return { LivePreviewListener: () => createElement('meta', { name: 'live-preview' }) }
})
const router = vi.hoisted(() => ({ push: () => {} }))
vi.mock('next/navigation', async (importOriginal) => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => router,
}))

import { SermonsPage } from '@/SermonsPage/config'
import { toSermonsContent, withSermonsDefaults } from '@/SermonsPage/data'
import { SERMONS_DEFAULTS, SERMONS_DESCRIPTION } from '@/SermonsPage/defaults'
import { PHOTO_CREDITS } from '@/SermonsPage/images/credits'

const image = { src: '/hero.jpg', width: 2400, height: 1600 }
const photos = { hero: { image, alt: '' } }

describe('the Sermons page global', () => {
  it('is the sermons-page global with drafts and four tabs', () => {
    expect(SermonsPage.slug).toBe('sermons-page')
    expect(SermonsPage.versions).toMatchObject({ drafts: { autosave: { interval: 100 } } })
    const tabs = SermonsPage.fields[0]
    if (tabs.type !== 'tabs') throw new Error('expected tabs')
    expect(tabs.tabs.map((tab) => ('name' in tab ? tab.name : ''))).toEqual([
      'hero',
      'latest',
      'archive',
      'meta',
    ])
  })

  it('lets visitors read only what is published', () => {
    const read = SermonsPage.access!.read as (args: unknown) => unknown
    // Drafts too for those whose roles read them; an account with no role, like a visitor
    expect(read({ req: { user: { id: 1, roles: ['pages'] } } })).toBe(true)
    expect(read({ req: { user: { id: 2, roles: ['reviewer'] } } })).toBe(true)
    expect(read({ req: { user: { id: 3, roles: [] } } })).toEqual({
      _status: { equals: 'published' },
    })
    expect(read({ req: { user: null } })).toEqual({ _status: { equals: 'published' } })
  })

  it('starts with the words the page had before it was editable', () => {
    expect(SERMONS_DEFAULTS).toEqual({
      hero: { heading: 'Listen Now' },
      latest: { heading: 'Latest Sermon', intro: 'Listen to our latest sermon here.' },
      archive: { heading: 'Sermon Archive' },
    })
  })

  it('gives the defaults whole until it was ever saved, and what was saved as it is', () => {
    expect(withSermonsDefaults({})).toBe(withSermonsDefaults(null))
    expect(withSermonsDefaults({}).hero).toEqual({ heading: 'Listen Now' })
    const saved = withSermonsDefaults({
      updatedAt: '2026-12-16T00:00:00.000Z',
      hero: { heading: 'Hear the Word' },
      latest: { heading: 'This Week', intro: '' },
      archive: { heading: 'Every Sermon' },
    } as never)
    expect(saved.hero.heading).toBe('Hear the Word')
    // An intro emptied on purpose stays empty
    expect(saved.latest.intro).toBe('')
  })
})

describe('what the page says', () => {
  it('uses the built-in photo unless one was chosen, at its focal point', () => {
    expect(toSermonsContent({ page: withSermonsDefaults(null), photos }).hero.photo.image).toBe(
      image,
    )
    const media = {
      id: 3,
      alt: ' A pulpit ',
      url: '/api/media/file/pulpit.jpg',
      mimeType: 'image/jpeg',
      focalX: 40,
      focalY: 20,
    } as Media
    const chosen = toSermonsContent({
      page: { ...SERMONS_DEFAULTS, hero: { heading: 'Listen Now', photo: media } },
      photos,
    })
    expect(chosen.hero.photo).toEqual({ media, alt: 'A pulpit', position: '40% 20%' })
  })

  it('makes paragraphs of the introductions, and none of an empty one', () => {
    const content = toSermonsContent({ page: withSermonsDefaults(null), photos })
    expect(content.latest).toEqual({
      heading: 'Latest Sermon',
      intro: ['Listen to our latest sermon here.'],
    })
    expect(content.archive).toEqual({ heading: 'Sermon Archive', intro: [] })
    const edited = toSermonsContent({
      page: {
        ...SERMONS_DEFAULTS,
        latest: { heading: 'This Week', intro: ' ' },
        archive: { heading: 'Every Sermon', intro: 'One.\n\nTwo,\nstill two.' },
      },
      photos,
    })
    expect(edited.latest.intro).toEqual([])
    expect(edited.archive.intro).toEqual(['One.', 'Two, still two.'])
  })

  it('gives its headings and introductions curly quotes, as the site shows words', () => {
    const content = toSermonsContent({
      page: {
        ...SERMONS_DEFAULTS,
        hero: { heading: "God's Word" },
        latest: { heading: "This Week's Sermon", intro: 'Hear "the Word."' },
        archive: { heading: "Pastor's Sermons", intro: '' },
      },
      photos,
    })
    expect(content.hero.heading).toBe('God’s Word')
    expect(content.latest).toEqual({ heading: 'This Week’s Sermon', intro: ['Hear “the Word.”'] })
    expect(content.archive.heading).toBe('Pastor’s Sermons')
  })
})

describe('Sermons page photos', () => {
  const dir = path.resolve(process.cwd(), 'src/SermonsPage/images')
  const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

  it('has a complete credit for every photo, and none for a missing one', () => {
    expect(Object.keys(PHOTO_CREDITS).sort()).toEqual([...files].sort())
    for (const credit of Object.values(PHOTO_CREDITS)) {
      expect(credit.photographer).not.toBe('')
      expect(credit.pageUrl).toMatch(/^https:\/\/www\.pexels\.com\/photo\//)
      expect(credit.license).toBe('Pexels License')
      expect(credit.downloaded).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
})

/** A page's HTML, once its async components have finished */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return new Response(prelude).text()
}

const searchParams = (value: Record<string, string> = {}) => ({
  searchParams: Promise.resolve(value),
})

describe('the Sermons page on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let data: typeof import('@/SermonsPage/data')
  let route: typeof import('@/app/(frontend)/sermons/page')
  const password = 'sermons-page-test-password'

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermons-page'))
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
    // A sermon with a recording, so the page has a latest sermon to show, and a newer one whose
    // recording isn't uploaded yet
    const context = { disableRevalidate: true }
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'Beth Brown', slug: kebab('Beth Brown') },
      context,
    })
    // Straight into the database: a real upload would store a file and fetch it for its length
    const now = new Date().toISOString()
    const recording = await payload.db.create({
      collection: 'sermon-audio',
      data: {
        filename: 'living-water.mp3',
        publicId: globalThis.crypto.randomUUID(),
        filesize: 30_000_000,
        mimeType: 'audio/mpeg',
        duration: 2700,
        createdAt: now,
        updatedAt: now,
      },
    })
    const sermon = (title: string, date: string, audio?: number) =>
      payload.create({
        collection: 'sermons',
        data: {
          title,
          slug: sermonSlug(date, title),
          date,
          service: 'morning',
          speaker: speaker.id,
          passages: [{ book: 'John', startChapter: 4 }],
          audio,
          _status: 'published',
        },
        context,
      })
    await sermon('Living Water', '2026-12-13T16:00:00.000Z', recording.id as number)
    await sermon('The Bread of Life', '2026-12-20T16:00:00.000Z')
    // Loaded once Payload has its database: they read the config as they load
    data = await import('@/SermonsPage/data')
    route = await import('@/app/(frontend)/sermons/page')
  }, 120_000)

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    nextCache.revalidateTag.mockClear()
    nextCache.revalidatePath.mockClear()
    request.draft = false
    request.headers = new Headers()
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
  const publish = (doc: Partial<SermonsPageDoc>) =>
    payload.updateGlobal({
      slug: 'sermons-page',
      data: { ...doc, _status: 'published' },
      ...asEditor(),
    })
  const saveDraft = (doc: Partial<SermonsPageDoc>) =>
    payload.updateGlobal({ slug: 'sermons-page', data: doc, draft: true, ...asEditor() })
  const read = () => payload.findGlobal({ slug: 'sermons-page', overrideAccess: false })
  const newestEntry = async () =>
    (
      await payload.find({
        collection: 'activity',
        where: { itemType: { equals: 'sermons-page' } },
        sort: '-id',
        limit: 1,
        depth: 0,
      })
    ).docs[0] as ActivityEntry | undefined

  const page = (search: Record<string, string> = {}) => html(route.default(searchParams(search)))
  const description = async () => (await route.generateMetadata(searchParams())).description

  // Run first: nothing is saved yet
  it('shows the words and photo it had before, until it is first published', async () => {
    const visitor = await read()
    expect(visitor.updatedAt).toBeUndefined()
    expect(data.withSermonsDefaults(visitor)).toEqual(SERMONS_DEFAULTS)

    const markup = await page()
    // Looks as designed ("Listen Now"), and reads as "Sermons: Listen Now"
    expect(markup).toMatch(/<h1[^>]*><span class="sr-only">Sermons: <\/span>Listen Now<\/h1>/)
    expect(markup).toContain('sermons-hero.jpg')
    expect(markup).toMatch(
      /id="latest-sermon">Latest Sermon<\/h2><p[^>]*>Listen to our latest sermon here\.<\/p>/,
    )
    expect(markup).toContain('Living Water')
    // No words between the archive's heading and its links, which are at the Watch frame's 15px
    expect(markup).toMatch(
      /id="sermon-archive">Sermon Archive<\/h2><nav aria-label="Browse sermons" class="mt-3 text-\[0.9375rem\]">/,
    )
    expect(markup).not.toContain('name="live-preview"')
    expect(await description()).toBe(SERMONS_DESCRIPTION)
  })

  // The same rule and the same cached read as the home page's Most Recent Sermon
  it('features the newest sermon with a recording, as the home page does', async () => {
    const markup = await page()
    const band = markup.slice(
      markup.indexOf('id="latest-sermon"'),
      markup.indexOf('id="sermon-archive"'),
    )
    // Was: the newest published sermon, recording or not
    expect(band).toContain('Living Water')
    expect(band).not.toContain('The Bread of Life')
    // The same one, through the same function
    const { getLatestSermon } = await import('@/sermons/queries')
    expect((await getLatestSermon())?.title).toBe('Living Water')
    const { getHomeContent } = await import('@/HomePage/data')
    const home = await getHomeContent({
      photos: { hero: photos.hero, whatToExpect: photos.hero, community: [] },
    })
    expect(home.panels.sermon.sermon?.title).toBe('Living Water')
    // Its title, speaker and day, and neither its service nor its length
    expect(band).toContain('Beth Brown')
    expect(band).toContain('Sunday, December 13, 2026')
    expect(band).not.toMatch(/Morning Worship|45 min/)

    // The archive lists both, the newer first
    const archive = markup.slice(markup.indexOf('id="sermon-archive"'))
    expect(archive.indexOf('The Bread of Life')).toBeGreaterThan(-1)
    expect(archive.indexOf('The Bread of Life')).toBeLessThan(archive.indexOf('Living Water'))
    // Only on the first page of all sermons, newest first
    const searches: Record<string, string>[] = [
      { q: 'water' },
      { sort: 'oldest' },
      { page: '2' },
      { year: '2026' },
    ]
    for (const search of searches) {
      expect(await page(search)).not.toContain('id="latest-sermon"')
    }
  })

  // Was: "No sermons match this search." and "Try fewer filters" whatever was searched for, and
  // a search for punctuation listed every sermon
  it('says what was searched for when nothing matches, and what to try', async () => {
    // The count, and the line before "see all sermons", without React's marks between texts
    const none = async (search: Record<string, string>) => {
      const markup = (await page(search)).replaceAll('<!-- -->', '')
      const status = markup.match(/<p[^>]*role="status"[^>]*>(.*?)<\/p>/)?.[1]
      const hint = markup.match(
        /<p>([^<]*)<a [^>]*href="\/sermons"[^>]*>see all sermons<\/a>\.<\/p>/,
      )
      return [status, hint?.[1]]
    }
    expect(await none({ q: 'zzqxv' })).toEqual([
      'No sermons match “zzqxv”.',
      'Try other words, or ',
    ])
    expect(await none({ q: 'zzqxv', year: '2026' })).toEqual([
      'No sermons match “zzqxv” with these filters.',
      'Try other words or fewer filters, or ',
    ])
    expect(await none({ speaker: 'nobody' })).toEqual([
      'No sermons match this search.',
      'Try fewer filters, or ',
    ])
    expect(await none({ year: '1999', service: 'evening' })).toEqual([
      'No sermons match this search.',
      'Try fewer filters, or ',
    ])
    // Nothing to look for matches nothing, rather than every sermon
    for (const q of ['%', '?!', '🙏']) {
      expect(await none({ q })).toEqual([`No sermons match “${q}”.`, 'Try other words, or '])
      expect(await page({ q })).not.toContain('Living Water')
    }
    // Found, it counts them
    expect((await none({ q: 'water' }))[0]).toBe('1 sermon matching “water”')
  })

  it('shows an editor’s words once published, at once, and records it', async () => {
    await publish({
      hero: { heading: 'Hear the Word' },
      latest: { heading: 'This Week', intro: 'Our newest message.\n\nPlay it here.' },
      archive: { heading: 'Every Sermon', intro: 'Preached at Coloma since 1990.' },
      meta: { description: '  Sermons from Coloma.  ' },
    })
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_sermons-page', { expire: 0 })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/sermons')
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      itemType: 'sermons-page',
      title: 'Sermons page',
      who: 'Ed Editor (editor@example.test)',
      audience: 'editors',
    })

    const markup = await page()
    expect(markup).toMatch(/<h1[^>]*><span class="sr-only">Sermons: <\/span>Hear the Word<\/h1>/)
    expect(markup).toMatch(
      /id="latest-sermon">This Week<\/h2><p[^>]*>Our newest message\.<\/p><p[^>]*>Play it here\.<\/p>/,
    )
    expect(markup).toMatch(
      /id="sermon-archive">Every Sermon<\/h2><p[^>]*>Preached at Coloma since 1990\.<\/p><nav/,
    )
    expect(await description()).toBe('Sermons from Coloma.')
  })

  it('shows an emptied introduction as no paragraph at all', async () => {
    await publish({ latest: { heading: 'This Week', intro: '' } })
    expect(await page()).toMatch(/id="latest-sermon">This Week<\/h2><div/)
  })

  it('keeps a draft to those whose roles read it, whom the live preview shows it', async () => {
    await saveDraft({ hero: { heading: 'Draft Heading' } })
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect(nextCache.revalidatePath).not.toHaveBeenCalled()
    expect(await page()).toContain('Hear the Word</h1>')

    // Draft mode alone isn't enough: only a signed-in editor sees the draft
    request.draft = true
    expect(await page()).toContain('Hear the Word</h1>')
    request.headers = new Headers({ Authorization: `JWT ${token}` })
    const preview = await page()
    expect(preview).toContain('Draft Heading</h1>')
    expect(preview).toContain('name="live-preview"')
  })

  it('can be changed only by those with the Pages role', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'sermons-page',
        data: { hero: { heading: 'Vandalized' } },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const rest = await api('/globals/sermons-page', {
      method: 'POST',
      body: JSON.stringify({ hero: { heading: 'Vandalized' } }),
    })
    expect(rest.status).toBe(403)
  })

  it('can be unpublished, which puts back the words it started with', async () => {
    const unpublish = await api(
      '/globals/sermons-page',
      { method: 'POST', body: JSON.stringify({ _status: 'draft' }) },
      true,
    )
    expect(unpublish.status).toBe(200)
    expect(await newestEntry()).toMatchObject({ action: 'unpublished', title: 'Sermons page' })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/sermons')
    expect(data.withSermonsDefaults(await data.getSermonsPage())).toEqual(SERMONS_DEFAULTS)
    expect(await page()).toContain('Listen Now</h1>')
  })
})
