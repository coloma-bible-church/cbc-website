// @vitest-environment node
import type { Payload, TypedUser } from 'payload'
import type { ReactNode } from 'react'
import { prerender } from 'react-dom/static'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { nextWeek } from '@/bulletins/dates'
import {
  findBulletinBySlug,
  findBulletinSermons,
  findLatestBulletin,
  getBulletin,
  getBulletinDraft,
  getLatestBulletin,
} from '@/bulletins/queries'
import { isSermonLine, serviceTime } from '@/bulletins/services'
import { PRAYER_REQUEST_MESSAGE } from '@/collections/Bulletins/hooks/refusePrayerRequests'
import type { Bulletin } from '@/payload-types'
import { sermonSlug, type Service } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Next.js' data cache, as in sermonQueries.int.spec.ts: one entry per function and arguments, and
// a cached function called inside another fails, as Next.js would run it every time
const dataCache = vi.hoisted(() => ({
  functions: new Map<string, { tags?: string[] }>(),
  entries: new Map<string, { name: string; value: string }>(),
}))
vi.mock('next/cache', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  const running = new AsyncLocalStorage<string>()
  return {
    unstable_cache: (
      fn: (...args: unknown[]) => Promise<unknown>,
      keyParts: string[],
      options: { tags?: string[] },
    ) => {
      const name = keyParts.join(',')
      dataCache.functions.set(name, options)
      return async (...args: unknown[]) => {
        const outer = running.getStore()
        if (outer) throw new Error(`${name} is called inside ${outer}, which Next.js won't cache`)
        const key = `${name}:${JSON.stringify(args)}`
        if (!dataCache.entries.has(key)) {
          const value = await running.run(name, () => fn(...args))
          dataCache.entries.set(key, { name, value: JSON.stringify(value) })
        }
        return JSON.parse(dataCache.entries.get(key)!.value)
      }
    },
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn(),
  }
})

// Pages render here without a request or Next.js' router
vi.mock('next/headers', () => ({
  draftMode: async () => ({ isEnabled: false }),
  headers: async () => new Headers(),
}))
vi.mock('@/components/LivePreviewListener', () => ({ LivePreviewListener: () => null }))

/** A page's HTML, once its async components have finished */
async function html(page: ReactNode | Promise<ReactNode>): Promise<string> {
  const { prelude } = await prerender(await page)
  return new Response(prelude).text()
}

/** What a page says, without its markup */
const textOf = (markup: string) =>
  markup
    .replace(/<!--.*?-->/g, '')
    .replace(/<[^>]+>/g, '')
    .replace(/&amp;/g, '&')
    .replace(/&#x27;/g, "'")
    .replace(/&quot;/g, '"')

// The links in some HTML, as [href, text]
const links = (markup: string) =>
  [...markup.matchAll(/<a [^>]*href="([^"]*)"[^>]*>(.*?)<\/a>/g)].map(([, href, text]) => [
    href.replace(/&amp;/g, '&'),
    textOf(text),
  ])

/** The field errors a save was turned away with */
async function fieldErrors(save: Promise<unknown>) {
  const error = await save.then(
    () => {
      throw new Error('It was saved')
    },
    (error: { data?: { errors?: { path: string; message: string }[] } }) => error,
  )
  return error.data?.errors
}

const params = <T>(value: T) => ({ params: Promise.resolve(value) })

// Outside Next.js there are no pages to refresh
const context = { disableRevalidate: true }

// A morning service's order, as an editor would type it
const morningOrder = (sermon: string) => [
  { label: 'Call to Worship', passage: 'Psalm 46:1–3' },
  { label: 'Hymn #100', detail: 'A Hymn of Praise' },
  { label: 'Scripture Reading', passage: 'John 8:12-30' },
  { label: 'Sermon', detail: sermon, passage: 'Joshua 18–19' },
  { label: 'Closing Hymn' },
]

describe('bulletins', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: TypedUser
  const sermonSlugs: Record<string, string> = {}
  // Bulletins a test makes, removed after it so the others see the same site
  const made: Bulletin['id'][] = []

  const create = async (data: Partial<Bulletin>, draft = false) => {
    const doc = await payload.create({
      collection: 'bulletins',
      data: { _status: draft ? 'draft' : 'published', ...data } as Bulletin,
      draft,
      context,
    })
    return doc
  }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('bulletins'))

    // The first account is an admin; this one is an editor
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password: 'test-password-1' },
    })
    editor = await payload.create({
      collection: 'users',
      data: { email: 'editor@example.test', password: 'test-password-2', roles: ['editor'] },
    })

    const sermon = async (title: string, date: string, service: Service, draft = false) => {
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          title,
          slug: sermonSlug(date, title),
          date,
          service,
          _status: draft ? 'draft' : 'published',
        },
        draft,
        context,
      })
      sermonSlugs[title] = doc.slug
    }
    // November 1, 2026 is the day daylight saving time ends: 11 AM is 16:00 UTC
    await sermon('Walking in the Light', '2026-11-01T16:00:00.000Z', 'morning')
    await sermon('The Good Shepherd', '2026-11-01T23:00:00.000Z', 'evening')
    // 9:30 PM in Coloma, already November 2 in UTC
    await sermon('A Late Word', '2026-11-02T02:30:00.000Z', 'other')
    await sermon('Still Being Edited', '2026-10-25T15:00:00.000Z', 'morning', true)

    await create({
      date: '2026-11-01T12:00:00.000Z',
      note: 'Fellowship meal after the morning service.',
      services: [
        {
          name: 'Sunday School',
          service: 'sunday-school',
          items: [{ label: 'Lesson', passage: 'Genesis 13' }],
        },
        {
          name: 'Morning Worship',
          service: 'morning',
          items: morningOrder('Walking in the Light'),
        },
        {
          name: 'Evening Service',
          service: 'evening',
          items: [{ label: 'Hymn #200' }, { label: 'Sermon', detail: 'The Good Shepherd' }],
        },
        {
          name: 'Wednesday Service',
          time: '6:30 PM',
          items: [{ label: 'Bible study and prayer meeting' }, { label: 'Class for children' }],
        },
      ],
      reading: { reference: 'Psalm 46', text: 'The first line\nThe second line' },
      announcements: [
        { title: 'Work day', text: 'Help tidy the grounds on Saturday. Ask at the church office.' },
        { text: 'The library is open after the evening service.' },
      ],
    })
    // An edit saved as a draft leaves the published bulletin as it was
    const nov1 = await findBulletinBySlug(payload, '2026-11-01')
    await payload.update({
      collection: 'bulletins',
      id: nov1!.id,
      data: { note: 'An edit not yet published.' },
      draft: true,
      context,
    })

    await create({
      date: '2026-10-25T12:00:00.000Z',
      services: [
        {
          name: 'Morning Worship',
          service: 'morning',
          items: [{ label: 'Sermon', detail: 'Still Being Edited' }],
        },
      ],
    })
    // Next week's, being prepared
    await create({ date: '2026-11-08T12:00:00.000Z' }, true)
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    dataCache.entries.clear()
  })

  afterEach(async () => {
    while (made.length) {
      await payload.delete({ collection: 'bulletins', id: made.pop()!, context })
    }
  })

  describe('access', () => {
    // An anonymous request to the REST API, as Payload's endpoints make it
    const anonymousREST = { overrideAccess: false, req: { payloadAPI: 'REST' as const } }

    it('lets anonymous visitors read only published bulletins, a page at a time', async () => {
      const found = await payload.find({
        collection: 'bulletins',
        limit: 0,
        depth: 5,
        ...anonymousREST,
      })
      expect(found.docs.map((doc) => doc.slug).sort()).toEqual(['2026-10-25', '2026-11-01'])
      // The published bulletin, not the draft edit on top of it
      expect(found.docs.find((doc) => doc.slug === '2026-11-01')?.note).toBe(
        'Fellowship meal after the morning service.',
      )
      // Asking for drafts doesn't show them either
      const drafts = await payload.find({ collection: 'bulletins', draft: true, ...anonymousREST })
      expect(drafts.docs.map((doc) => doc.slug)).not.toContain('2026-11-08')
      expect(drafts.docs.map((doc) => doc.note)).not.toContain('An edit not yet published.')
      // capPublicReads
      expect(found.limit).toBe(10)
      const many = await payload.find({ collection: 'bulletins', limit: 1000, ...anonymousREST })
      expect(many.limit).toBe(50)
    })

    it('keeps anonymous visitors from versions and from changing anything', async () => {
      const [bulletin] = (await payload.find({ collection: 'bulletins', limit: 1 })).docs
      const forbidden = { status: 403 }
      await expect(
        payload.findVersions({ collection: 'bulletins', ...anonymousREST }),
      ).rejects.toMatchObject(forbidden)
      await expect(
        payload.create({
          collection: 'bulletins',
          data: { date: '2026-12-06T12:00:00.000Z' } as Bulletin,
          ...anonymousREST,
        }),
      ).rejects.toMatchObject(forbidden)
      await expect(
        payload.update({
          collection: 'bulletins',
          id: bulletin.id,
          data: { note: 'Changed' },
          ...anonymousREST,
        }),
      ).rejects.toMatchObject(forbidden)
      await expect(
        payload.delete({ collection: 'bulletins', id: bulletin.id, ...anonymousREST }),
      ).rejects.toMatchObject(forbidden)
    })

    it('lets editors create a bulletin, keep it as a draft and publish it', async () => {
      const asEditor = { overrideAccess: false, user: editor, context } as const
      const draft = await payload.create({
        collection: 'bulletins',
        data: { date: '2025-06-01T12:00:00.000Z', _status: 'draft' } as Bulletin,
        draft: true,
        ...asEditor,
      })
      made.push(draft.id)
      expect(await findBulletinBySlug(payload, '2025-06-01')).toBeNull()
      expect((await getBulletinDraft('2025-06-01', editor))?.id).toBe(draft.id)

      await payload.update({
        collection: 'bulletins',
        id: draft.id,
        data: { _status: 'published' },
        ...asEditor,
      })
      expect((await findBulletinBySlug(payload, '2025-06-01'))?.id).toBe(draft.id)
    })
  })

  describe('dates and slugs', () => {
    it('take the slug from the day, kept at noon UTC as the admin’s day picker saves it', async () => {
      // From the API, any time of the day
      const doc = await create({ date: '2025-03-02T03:00:00.000Z' }, true)
      made.push(doc.id)
      expect(doc.slug).toBe('2025-03-02')
      expect(doc.date).toBe('2025-03-02T12:00:00.000Z')

      // The address follows the date
      const moved = await payload.update({
        collection: 'bulletins',
        id: doc.id,
        data: { date: '2025-03-09T12:00:00.000Z' },
        context,
      })
      expect(moved.slug).toBe('2025-03-09')
    })

    it('allow one bulletin a day, drafts included, and say so on the date', async () => {
      const errors = await fieldErrors(create({ date: '2026-11-08T12:00:00.000Z' }))
      expect(errors).toEqual([
        expect.objectContaining({
          path: 'date',
          message:
            'There’s already a bulletin for November 8, 2026. Open that one to change it, or choose another date.',
        }),
      ])
      // Not when a bulletin is saved again on its own day
      const nov1 = await findBulletinBySlug(payload, '2026-11-01')
      await expect(
        payload.update({
          collection: 'bulletins',
          id: nov1!.id,
          data: { date: '2026-11-01T12:00:00.000Z' },
          draft: true,
          context,
        }),
      ).resolves.toMatchObject({ slug: '2026-11-01' })
    })

    it('need a date, even for a draft', async () => {
      expect(await fieldErrors(create({}, true))).toEqual([
        expect.objectContaining({
          path: 'date',
          message: 'Choose the date it’s for. It gives the bulletin its address.',
        }),
      ])
    })

    it('make a copy of a bulletin next week’s', async () => {
      const original = await create({
        date: '2025-04-06T12:00:00.000Z',
        services: [{ name: 'Morning Worship', service: 'morning', items: [{ label: 'Hymn #1' }] }],
      })
      made.push(original.id)
      const copy = await payload.duplicate({ collection: 'bulletins', id: original.id, context })
      made.push(copy.id)
      expect(copy.slug).toBe('2025-04-13')
      expect(copy.date).toBe('2025-04-13T12:00:00.000Z')
      expect(copy.services?.[0].items?.[0].label).toBe('Hymn #1')
      expect(nextWeek('2025-12-28T12:00:00.000Z')).toBe('2026-01-04T12:00:00.000Z')
    })

    it('start with the weekly services, ready for their items', async () => {
      const doc = await create({ date: '2025-05-04T12:00:00.000Z' }, true)
      made.push(doc.id)
      expect(doc.services?.map(({ name, service }) => [name, service ?? null])).toEqual([
        ['Sunday School', 'sunday-school'],
        ['Morning Worship', 'morning'],
        ['Evening Service', 'evening'],
        ['Wednesday Service', null],
      ])
    })

    it('keep Bible references as typed, and turn away what isn’t one', async () => {
      const nov1 = await findBulletinBySlug(payload, '2026-11-01')
      const morning = nov1!.services![1].items!
      expect(morning.map((item) => item.passage ?? null)).toEqual([
        'Psalm 46:1–3',
        null,
        'John 8:12-30',
        'Joshua 18–19',
        null,
      ])

      const errors = await fieldErrors(
        create({
          date: '2025-07-06T12:00:00.000Z',
          services: [{ name: 'Morning', items: [{ label: 'Reading', passage: 'Hezekiah 3' }] }],
        }),
      )
      expect(errors).toEqual([
        expect.objectContaining({
          path: 'services.0.items.0.passage',
          message: expect.stringContaining('Enter a Bible reference'),
        }),
      ])
    })
  })

  describe('prayer requests', () => {
    it('are turned away from announcements and the note, drafts included', async () => {
      const errors = await fieldErrors(
        create(
          {
            date: '2025-08-03T12:00:00.000Z',
            note: 'Please pray for those travelling this week.',
            announcements: [
              { text: 'Coffee after the service.' },
              { title: 'Prayer requests', text: 'A list of names.' },
            ],
          },
          true,
        ),
      )
      expect(errors?.map(({ path, message }) => [path, message])).toEqual([
        ['note', PRAYER_REQUEST_MESSAGE],
        ['announcements.1.title', PRAYER_REQUEST_MESSAGE],
      ])
      expect(
        await payload.count({ collection: 'bulletins', where: { slug: { equals: '2025-08-03' } } }),
      ).toEqual({ totalDocs: 0 })
    })

    it('don’t stop a prayer meeting or a sermon about prayer', async () => {
      const doc = await create({
        date: '2025-08-10T12:00:00.000Z',
        services: [
          {
            name: 'Wednesday Service',
            items: [
              { label: 'Prayer meeting' },
              { label: 'Sermon', detail: 'Pray for One Another' },
            ],
          },
        ],
        announcements: [{ text: 'The prayer meeting moves to Thursday this week.' }],
      })
      made.push(doc.id)
      expect(doc.slug).toBe('2025-08-10')
    })
  })

  describe('the latest bulletin', () => {
    it('is the published one with the latest date, not a draft being prepared', async () => {
      expect((await findLatestBulletin(payload))?.slug).toBe('2026-11-01')
      expect((await getLatestBulletin())?.note).toBe('Fellowship meal after the morning service.')
    })

    it('moves on once a later one is published', async () => {
      const later = await create({ date: '2026-11-15T12:00:00.000Z' })
      made.push(later.id)
      expect((await getLatestBulletin())?.slug).toBe('2026-11-15')
    })

    it('is cached with the bulletins, and a day’s sermons with the sermons', async () => {
      expect(dataCache.functions.get('latest-bulletin')?.tags).toEqual(['bulletins'])
      expect(dataCache.functions.get('bulletin-list')?.tags).toEqual(['bulletins'])
      expect(dataCache.functions.get('bulletin')?.tags).toEqual(['bulletins'])
      expect(dataCache.functions.get('bulletin-sermons')?.tags).toEqual(['sermons'])
    })
  })

  describe('lookups by slug', () => {
    it('find published bulletins, and only dates reach the database', async () => {
      expect((await getBulletin('2026-11-01'))?.slug).toBe('2026-11-01')
      // A draft, unless an editor previews it
      expect(await getBulletin('2026-11-08')).toBeNull()
      expect((await getBulletinDraft('2026-11-08', editor))?.slug).toBe('2026-11-08')
      const find = vi.spyOn(payload, 'find')
      expect(await getBulletin('latest')).toBeNull()
      expect(await getBulletin('2026-11-01-x')).toBeNull()
      expect(find).not.toHaveBeenCalled()
      find.mockRestore()
    })
  })

  describe('sermon links', () => {
    it('find the day’s published sermons by service, on the church’s calendar', async () => {
      expect(await findBulletinSermons(payload, '2026-11-01')).toEqual({
        morning: { slug: sermonSlugs['Walking in the Light'], title: 'Walking in the Light' },
        evening: { slug: sermonSlugs['The Good Shepherd'], title: 'The Good Shepherd' },
        other: { slug: sermonSlugs['A Late Word'], title: 'A Late Word' },
      })
      expect(await findBulletinSermons(payload, '2026-11-02')).toEqual({})
      // A draft isn't linked
      expect(await findBulletinSermons(payload, '2026-10-25')).toEqual({})
    })

    it('come from a line labelled Sermon', () => {
      expect(['Sermon', 'sermon:', ' Sermon (evening)'].map(isSermonLine)).toEqual([
        true,
        true,
        true,
      ])
      expect(['Sermons for children', 'Pre-sermon hymn', 'Lesson'].map(isSermonLine)).toEqual([
        false,
        false,
        false,
      ])
    })
  })

  describe('pages', () => {
    const bulletinPage = () => import('@/app/(frontend)/bulletins/[slug]/page')

    it('show a bulletin’s services, reading, announcements and weekly services', async () => {
      const { default: BulletinPage } = await bulletinPage()
      const markup = await html(BulletinPage(params({ slug: '2026-11-01' })))
      const text = textOf(markup)

      expect(markup).toMatch(/<time [^>]*>November 1, 2026<\/time><\/h1>/)
      expect(text).toContain('Fellowship meal after the morning service.')
      expect(text).not.toContain('An edit not yet published.')
      // Each service with its time: the usual one, unless the editor typed another
      expect(text).toMatch(/Sunday School9:45 AMLesson \(Genesis 13\)/)
      expect(text).toMatch(/Morning Worship11:00 AMCall to Worship \(Psalm 46:1–3\)Hymn #100/)
      expect(text).toContain('Hymn #100 (A Hymn of Praise)')
      expect(text).toContain('Sermon (Walking in the Light, Joshua 18–19)')
      expect(text).toMatch(/Evening Service6:00 PM/)
      expect(text).toMatch(
        /Wednesday Service6:30 PMBible study and prayer meetingClass for children/,
      )
      expect(markup).toMatch(/<ol[^>]*><li>/)

      expect(text).toContain(
        'Congregational Scripture ReadingPsalm 46The first line\nThe second line',
      )
      expect(text).toContain(
        'AnnouncementsWork dayHelp tidy the grounds on Saturday. Ask at the church office.',
      )
      expect(text).toContain('The library is open after the evening service.')
      expect(text).toContain(
        'Weekly ServicesSunday SchoolSunday 9:45 AMMorning WorshipSunday 11:00 AM' +
          'Evening ServiceSunday 6:00 PMWednesday ServiceWednesday 6:30 PM',
      )
    })

    it('link a Sermon line to that day’s published sermon for its service', async () => {
      const { default: BulletinPage } = await bulletinPage()
      const nov1 = links(await html(BulletinPage(params({ slug: '2026-11-01' }))))
      expect(nov1).toEqual([
        ['/bulletins', 'Bulletins'],
        [`/sermons/${sermonSlugs['Walking in the Light']}`, 'Walking in the Light, Joshua 18–19'],
        [`/sermons/${sermonSlugs['The Good Shepherd']}`, 'The Good Shepherd'],
      ])
      // Its sermon is still a draft
      const oct25 = links(await html(BulletinPage(params({ slug: '2026-10-25' }))))
      expect(oct25).toEqual([['/bulletins', 'Bulletins']])
    })

    it('link the label when a Sermon line has no title', async () => {
      const doc = await create({
        date: '2025-09-07T12:00:00.000Z',
        services: [{ name: 'Morning Worship', service: 'morning', items: [{ label: 'Sermon' }] }],
      })
      made.push(doc.id)
      await payload.create({
        collection: 'sermons',
        data: {
          title: 'Untitled Sunday',
          slug: '2025-09-07-untitled-sunday',
          date: '2025-09-07T15:00:00.000Z',
          service: 'morning',
          _status: 'published',
        },
        context,
      })
      const { default: BulletinPage } = await bulletinPage()
      const markup = await html(BulletinPage(params({ slug: '2025-09-07' })))
      expect(links(markup)).toContainEqual([
        expect.stringMatching(/^\/sermons\/2025-09-07-/),
        'Sermon',
      ])
    })

    it('are marked for the print rules, which print the bulletin alone in two columns', async () => {
      const { default: BulletinPage } = await bulletinPage()
      const markup = await html(BulletinPage(params({ slug: '2026-11-01' })))
      expect(markup).toMatch(/^<article class="bulletin /)
      expect(markup).toContain('print:grid-cols-2')
      expect(markup).toMatch(/<nav aria-label="Breadcrumb" class="[^"]*print:hidden/)
    })

    it('aren’t found for drafts and made-up dates', async () => {
      const { default: BulletinPage } = await bulletinPage()
      for (const slug of ['2026-11-08', '2030-01-06', 'latest']) {
        await expect(html(BulletinPage(params({ slug })))).rejects.toMatchObject({
          digest: 'NEXT_HTTP_ERROR_FALLBACK;404',
        })
      }
    })

    it('have their own titles and addresses, and the latest are built ahead', async () => {
      const { generateMetadata, generateStaticParams } = await bulletinPage()
      expect(await generateMetadata(params({ slug: '2026-11-01' }))).toMatchObject({
        title: 'Bulletin for November 1, 2026 | Coloma Bible Church',
        description:
          'The order of service and announcements at Coloma Bible Church for Sunday, November 1, 2026.',
        alternates: { canonical: '/bulletins/2026-11-01' },
      })
      expect(await generateMetadata(params({ slug: '2026-11-08' }))).toEqual({})
      expect(await generateStaticParams()).toEqual([{ slug: '2026-11-01' }, { slug: '2026-10-25' }])
    })

    it('show the latest bulletin at /bulletin', async () => {
      const { default: LatestBulletinPage, generateMetadata } =
        await import('@/app/(frontend)/bulletin/page')
      const markup = await html(LatestBulletinPage())
      expect(markup).toContain('November 1, 2026</time></h1>')
      expect(links(markup)).toContainEqual([
        `/sermons/${sermonSlugs['Walking in the Light']}`,
        'Walking in the Light, Joshua 18–19',
      ])
      expect(await generateMetadata()).toMatchObject({
        title: 'Bulletin for November 1, 2026 | Coloma Bible Church',
        alternates: { canonical: '/bulletin' },
      })
    })

    it('list the published bulletins by date, the latest first', async () => {
      await create({ date: '2025-12-28T12:00:00.000Z' }).then((doc) => made.push(doc.id))
      const { default: BulletinsPage, metadata } = await import('@/app/(frontend)/bulletins/page')
      const markup = await html(BulletinsPage())
      expect(links(markup)).toEqual([
        ['/bulletin', 'The latest bulletin'],
        ['/bulletins/2026-11-01', 'November 1, 2026'],
        ['/bulletins/2026-10-25', 'October 25, 2026'],
        ['/bulletins/2025-12-28', 'December 28, 2025'],
      ])
      expect(markup).toMatch(/>2026<\/h2>.*>2025<\/h2>/)
      expect(metadata).toMatchObject({
        title: 'Bulletins | Coloma Bible Church',
        alternates: { canonical: '/bulletins' },
      })
    })
  })

  describe('the sitemap', () => {
    it('lists the latest bulletin, the list and each published bulletin', async () => {
      const { GET } = await import('@/app/(frontend)/(sitemaps)/bulletins-sitemap.xml/route')
      const xml = await (await GET()).text()
      const entries = [...xml.matchAll(/<loc>[^<]*?(\/bulletins?[^<]*)<\/loc>\s*<lastmod>([^<]*)/g)]
      const lastmod = Object.fromEntries(entries.map(([, path, date]) => [path, date]))
      const nov1 = await findBulletinBySlug(payload, '2026-11-01')
      const oct25 = await findBulletinBySlug(payload, '2026-10-25')
      expect(lastmod).toEqual({
        '/bulletin': nov1!.updatedAt,
        '/bulletins': [nov1!.updatedAt, oct25!.updatedAt].sort().at(-1),
        '/bulletins/2026-11-01': nov1!.updatedAt,
        '/bulletins/2026-10-25': oct25!.updatedAt,
      })
    })
  })

  describe('revalidation', () => {
    it('refreshes a bulletin’s page and the cached lists when it’s published or unpublished', async () => {
      const { revalidatePath, revalidateTag } = await import('next/cache')
      vi.mocked(revalidatePath).mockClear()
      vi.mocked(revalidateTag).mockClear()

      const doc = await payload.create({
        collection: 'bulletins',
        data: { date: '2025-10-05T12:00:00.000Z', _status: 'published' } as Bulletin,
      })
      made.push(doc.id)
      expect(revalidatePath).toHaveBeenCalledWith('/bulletins/2025-10-05')
      expect(revalidateTag).toHaveBeenCalledWith('bulletins', 'max')

      await payload.update({ collection: 'bulletins', id: doc.id, data: { _status: 'draft' } })
      expect(revalidateTag).toHaveBeenLastCalledWith('bulletins', { expire: 0 })
    })
  })

  describe('service times', () => {
    it('are the typed time, or else the usual time of the service’s sermons', () => {
      expect(serviceTime({ time: ' 10:30 AM ', service: 'morning' })).toBe('10:30 AM')
      expect(serviceTime({ service: 'morning' })).toBe('11:00 AM')
      expect(serviceTime({ service: 'evening' })).toBe('6:00 PM')
      expect(serviceTime({ service: 'other' })).toBeUndefined()
      expect(serviceTime({})).toBeUndefined()
    })
  })
})
