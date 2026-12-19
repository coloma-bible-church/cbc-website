// @vitest-environment node
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import type { WeeklyService } from '@/events/arrange'
import { WEEKLY_SERVICES_KEY } from '@/google/weeklyServices'
import type {
  ActivityEntry,
  ContactPage as ContactPageDoc,
  SiteSetting,
  User,
} from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

import { ContactPage } from '@/ContactPage/config'
import { toContactContent, toContactFacts, withContactDefaults } from '@/ContactPage/data'
import { CONTACT_DEFAULTS } from '@/ContactPage/defaults'
import { DRAFT_RESTORE_REFUSED } from '@/utilities/pageGlobal'

const image = { src: '/hero.jpg', width: 2400, height: 1600 }

describe('the Contact page global', () => {
  it('is the contact-page global with drafts and three tabs', () => {
    expect(ContactPage.slug).toBe('contact-page')
    expect(ContactPage.versions).toMatchObject({ drafts: { autosave: { interval: 100 } } })
    const tabs = ContactPage.fields[0]
    if (tabs.type !== 'tabs') throw new Error('expected tabs')
    expect(tabs.tabs.map((tab) => ('name' in tab ? tab.name : ''))).toEqual([
      'hero',
      'body',
      'meta',
    ])
  })

  it('lets visitors read only what is published', () => {
    const read = ContactPage.access!.read as (args: unknown) => unknown
    // Drafts too for those whose roles read them; an account with no role, like a visitor
    expect(read({ req: { user: { id: 1, roles: ['pages'] } } })).toBe(true)
    expect(read({ req: { user: { id: 2, roles: ['reviewer'] } } })).toBe(true)
    expect(read({ req: { user: { id: 3, roles: [] } } })).toEqual({
      _status: { equals: 'published' },
    })
    expect(read({ req: { user: null } })).toEqual({ _status: { equals: 'published' } })
  })

  it('gives the defaults whole until it was ever saved, and what was saved as it is', () => {
    expect(withContactDefaults({})).toBe(withContactDefaults(null))
    // As the menu's link and the page's title say
    expect(withContactDefaults({}).hero).toEqual({ heading: 'Contact' })
    const saved = withContactDefaults({
      updatedAt: '2026-12-12T00:00:00.000Z',
      hero: { heading: 'Reach Us' },
      body: { intro: 'Hello.', note: '' },
    } as never)
    expect(saved.hero.heading).toBe('Reach Us')
    expect(saved.body?.note).toBe('')
  })
})

const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService

describe('what the page shows', () => {
  const settings: Partial<SiteSetting> = {
    address: { street: '1 Main St', city: 'Coloma', state: 'MI', zip: '49038' },
    phone: '269-468-3411',
    email: ' info@example.org ',
  }
  // As getChurchServices gives them: the About page's services, as the calendar has them now
  const services = [service('Morning Worship', 0, '11:00'), service('Prayer', 3, '18:30')]

  it('makes the facts from Site settings and the church’s services, leaving out what is blank', () => {
    const facts = toContactFacts(settings, services)
    expect(facts).toMatchObject({
      addressLines: ['1 Main St', 'Coloma, MI 49038'],
      phone: '269-468-3411',
      telHref: 'tel:+12694683411',
      email: 'info@example.org',
      services: [
        { title: 'Morning Worship', when: 'Sun\u00a011:00\u00a0am' },
        { title: 'Prayer', when: 'Wed\u00a06:30\u00a0pm' },
      ],
    })
    expect(facts.directionsUrl).toContain('https://www.google.com/maps/search/?api=1&query=')
    expect(toContactFacts(null)).toEqual({
      addressLines: [],
      directionsUrl: null,
      phone: '',
      telHref: null,
      email: '',
      services: [],
    })
  })

  it('uses the built-in photo unless one was chosen, and splits paragraphs', () => {
    const content = toContactContent({
      page: { ...withContactDefaults(null), body: { intro: 'A\n\nB', note: '' } },
      settings,
      services,
      photos: { hero: { image, alt: '' } },
    })
    expect(content.hero.photo.image).toBe(image)
    expect(content.intro).toEqual(['A', 'B'])
    expect(content.note).toEqual([])
  })

  it('gives its heading, paragraphs and service names curly quotes, as the site shows words', () => {
    const content = toContactContent({
      page: {
        ...withContactDefaults(null),
        hero: { heading: "We'd Love to Hear From You" },
        body: { intro: 'Say "hello."', note: "We'll reply." },
      },
      settings: null,
      services: [service("Children's Church", 0, '11:00')],
      photos: { hero: { image, alt: '' } },
    })
    expect(content.hero.heading).toBe('We’d Love to Hear From You')
    expect([content.intro, content.note]).toEqual([['Say “hello.”'], ['We’ll reply.']])
    expect(content.facts.services.map(({ title }) => title)).toEqual(['Children’s Church'])
  })
})

describe('the route', () => {
  it('exists, with its title', () => {
    const file = path.resolve(process.cwd(), 'src/app/(frontend)/contact/page.tsx')
    expect(existsSync(file)).toBe(true)
    // pageMetadata adds "| Coloma Bible Church" (tests/int/pageMetadata.int.spec.ts)
    expect(readFileSync(file, 'utf8')).toContain("title: 'Contact',")
  })
})

describe('the Contact page global on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let data: typeof import('@/ContactPage/data')
  const password = 'contact-page-test-password'
  const photos = { hero: { image, alt: '' } }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('contact-page'))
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
    data = await import('@/ContactPage/data')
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
  const publish = (doc: Partial<ContactPageDoc>) =>
    payload.updateGlobal({
      slug: 'contact-page',
      data: { ...doc, _status: 'published' },
      ...asEditor(),
    })
  const saveDraft = (doc: Partial<ContactPageDoc>) =>
    payload.updateGlobal({ slug: 'contact-page', data: doc, draft: true, ...asEditor() })
  const read = (draft = false, user: User | null = null) =>
    payload.findGlobal({ slug: 'contact-page', draft, overrideAccess: false, user })
  const newestEntry = async () =>
    (
      await payload.find({
        collection: 'activity',
        where: { itemType: { equals: 'contact-page' } },
        sort: '-id',
        limit: 1,
        depth: 0,
      })
    ).docs[0] as ActivityEntry | undefined
  const entryCount = async () =>
    (
      await payload.count({
        collection: 'activity',
        where: { itemType: { equals: 'contact-page' } },
      })
    ).totalDocs

  // Run first: nothing is saved yet
  it('shows visitors the defaults until it is first published', async () => {
    const visitor = await read()
    expect(visitor.updatedAt).toBeUndefined()
    expect(visitor.hero).toBeUndefined()
    expect(data.withContactDefaults(visitor)).toEqual(CONTACT_DEFAULTS)
    const content = await data.getContactContent({ photos })
    expect(content.hero.heading).toBe('Contact')
    expect(content.intro).toEqual([CONTACT_DEFAULTS.body.intro])
    expect(content.note).toEqual([CONTACT_DEFAULTS.body.note])
    // The facts are Site settings' own, which a new site starts with
    expect(content.facts.addressLines).toEqual(['211 Wilson St', 'Coloma, MI 49038'])
    expect(content.facts.telHref).toBe('tel:+12694683411')
    expect(content.facts.email).toBe('info@colomabible.org')
    // No times while the website has never read the church's calendar, never times of its own
    expect(content.facts.services).toEqual([])
  })

  it('lists the About page’s services with their days and times from the calendar', async () => {
    // The copy the calendar refresh saves (src/google/weeklyServices.ts), as when Google can't be
    // read: here it never can be
    await payload.kv.set(WEEKLY_SERVICES_KEY, {
      savedAt: new Date().toISOString(),
      services: [
        service('Bible Study and Prayer Meeting', 3, '18:30'),
        service('Evening Worship', 0, '18:00'),
        service('Morning Worship', 0, '11:00'),
        service('Sunday School', 0, '09:45'),
        // On the calendar, but no row on the About page
        service('Youth Group', 5, '19:00'),
      ],
    })
    try {
      const lines = (await data.getContactContent({ photos })).facts.services.map(
        ({ title, when }) => `${title} · ${when.replace(/\u00a0/g, ' ')}`,
      )
      // The About page's default rows, in their order
      expect(lines).toEqual([
        'Sunday School · Sun 9:45 am',
        'Morning Worship · Sun 11:00 am',
        'Evening Worship · Sun 6:00 pm',
        'Bible Study and Prayer Meeting · Wed 6:30 pm',
      ])
    } finally {
      await payload.kv.delete(WEEKLY_SERVICES_KEY)
    }
  })

  it('publishes for everyone, refreshes the Contact page at once, and records it', async () => {
    await publish({ hero: { heading: 'Version A' } })
    expect((await read()).hero?.heading).toBe('Version A')
    // The rest is the defaults, filled in by the admin
    expect((await read()).body?.intro).toBe(CONTACT_DEFAULTS.body.intro)
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_contact-page', { expire: 0 })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/contact')
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      itemType: 'contact-page',
      title: 'Contact page',
      who: 'Ed Editor (editor@example.test)',
      audience: 'editors',
    })
    expect((await data.getContactContent({ photos })).hero.heading).toBe('Version A')
  })

  it('keeps a draft to those whose roles read it, and leaves the site as it was', async () => {
    const before = await entryCount()
    await saveDraft({ hero: { heading: 'Version B' } })
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect(nextCache.revalidatePath).not.toHaveBeenCalled()

    expect((await read()).hero?.heading).toBe('Version A')
    expect((await read(true)).hero?.heading).toBe('Version A')
    const rest = await api('/globals/contact-page?draft=true')
    expect(((await rest.json()) as ContactPageDoc).hero?.heading).toBe('Version A')
    expect((await read(true, editor)).hero?.heading).toBe('Version B')
    expect((await data.findContactPage(payload, editor)).hero?.heading).toBe('Version B')
    expect((await data.getContactContent({ photos })).hero.heading).toBe('Version A')
    expect((await data.getContactContent({ photos, previewUser: editor })).hero.heading).toBe(
      'Version B',
    )
    expect(await entryCount()).toBe(before + 1)
    expect(await newestEntry()).toMatchObject({ action: 'savedDraft' })
  })

  it('doesn’t record the live preview’s autosaves', async () => {
    const before = await entryCount()
    const autosave = await api(
      '/globals/contact-page?draft=true&autosave=true',
      { method: 'POST', body: JSON.stringify({ body: { intro: 'Typing…' } }) },
      true,
    )
    expect(autosave.status).toBe(200)
    expect(await entryCount()).toBe(before)
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect((await read(true, editor)).body?.intro).toBe('Typing…')
    expect((await read()).body?.intro).toBe(CONTACT_DEFAULTS.body.intro)
  })

  it('can be changed only by those with the Pages role', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'contact-page',
        data: { hero: { heading: 'Vandalized' } },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const rest = await api('/globals/contact-page', {
      method: 'POST',
      body: JSON.stringify({ hero: { heading: 'Vandalized' } }),
    })
    expect(rest.status).toBe(403)
  })

  it('can be unpublished, which puts the defaults back on the site', async () => {
    const unpublish = await api(
      '/globals/contact-page',
      { method: 'POST', body: JSON.stringify({ _status: 'draft' }) },
      true,
    )
    expect(unpublish.status).toBe(200)
    expect(await newestEntry()).toMatchObject({ action: 'unpublished', title: 'Contact page' })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/contact')
    expect(data.withContactDefaults(await data.getContactPage())).toEqual(CONTACT_DEFAULTS)
  })

  it('records restoring an earlier version; a draft can’t be restored over the published page', async () => {
    const versionOf = async (heading: string, status: 'draft' | 'published') =>
      (
        await payload.findGlobalVersions({
          slug: 'contact-page',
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
      slug: 'contact-page',
      id: await versionOf('Version A', 'published'),
      ...asEditor(),
    })
    expect((await read()).hero?.heading).toBe('Version A')
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/contact')
    expect(await newestEntry()).toMatchObject({
      action: 'restored',
      title: 'Contact page',
      changedFields: expect.arrayContaining(['hero']),
    })

    // It would take the page off the site (tests/int/pageGlobalRestore.int.spec.ts)
    await expect(
      payload.restoreGlobalVersion({
        slug: 'contact-page',
        id: await versionOf('Version B', 'draft'),
        ...asEditor(),
      }),
    ).rejects.toThrow(DRAFT_RESTORE_REFUSED)
    expect((await read()).hero?.heading).toBe('Version A')
    expect(await newestEntry()).toMatchObject({ action: 'restored' })
  })
})
