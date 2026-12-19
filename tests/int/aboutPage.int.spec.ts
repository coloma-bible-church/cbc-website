// @vitest-environment node
import type { StaticImageData } from 'next/image'
import { handleEndpoints, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { AboutPage as AboutPageConfig } from '@/AboutPage/config'
import type { AboutBuiltInPhotos } from '@/AboutPage/data'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import {
  serviceChoice,
  serviceNote,
  serviceRowLabel,
  siteServicesOf,
} from '@/AboutPage/siteServices'
import type { WeeklyService } from '@/events/arrange'
import { serviceKey } from '@/events/weekly'
import { WEEKLY_SERVICES_KEY } from '@/google/weeklyServices'
import type { AboutPage, ActivityEntry, Media, User } from '@/payload-types'
import { DEFAULT_SERVICE_TIMES } from '@/SiteSettings/format'
import { paragraphsOf } from '@/utilities/typography'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

const image = (src: string) => ({ src, width: 1600, height: 800 }) as StaticImageData
const BUILT_IN: AboutBuiltInPhotos = {
  hero: { image: image('/hero.jpg'), alt: '', position: '50% 50%' },
  services: [1, 2, 3, 4].map((n) => ({ image: image(`/service-${n}.jpg`), alt: `Service ${n}` })),
}

const NBSP = '\u00a0'

// The church's weekly services as the calendar has them (getWeeklyServices)
const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService
const SCHOOL = service('Sunday School', 0, '09:45')
const MORNING = service('Morning Worship', 0, '11:00')
const EVENING = service('Evening Worship', 0, '18:00')
const WEDNESDAY = service('Bible Study and Prayer Meeting', 3, '18:30')
const CALENDAR = [SCHOOL, MORNING, EVENING, WEDNESDAY]

/** A row that picked this service, as the admin saves it */
const row = (picked: WeeklyService, lines = [{ text: 'Come.' }]) => ({
  calendarService: serviceKey(picked),
  lines,
})

// A field of the global, by its path ("hero.heading"); a named tab is a group
function configField(path: string): Field {
  const flat = (list: Field[]): Field[] =>
    list.flatMap((field): Field[] => {
      if (field.type === 'row') return flat(field.fields)
      if (field.type !== 'tabs') return [field]
      return field.tabs.flatMap((tab) =>
        'name' in tab && tab.name
          ? [{ type: 'group', name: tab.name, fields: tab.fields }]
          : flat(tab.fields),
      )
    })
  let fields = AboutPageConfig.fields
  let found: Field | undefined
  for (const name of path.split('.')) {
    found = flat(fields).find((field) => 'name' in field && field.name === name)
    if (!found) throw new Error(`No field ${path}`)
    fields = 'fields' in found ? found.fields : []
  }
  return found!
}
const defaultOf = (path: string) => {
  const field = configField(path)
  return 'defaultValue' in field ? field.defaultValue : undefined
}

describe('the About page’s Why we exist', () => {
  it('says the words also show on the home page', () => {
    const field = configField('why.text')
    expect((field as { admin?: { description?: string } }).admin?.description).toContain(
      'home page',
    )
  })
})

const sentences = (text: string) => (text.match(/[.?!](\s|$)/g) ?? []).length

describe('the About page global’s shape and defaults', () => {
  it('starts with the agreed words, in the admin and on the site', () => {
    expect(AboutPageConfig.slug).toBe('about-page')
    expect(defaultOf('hero.heading')).toBe('About Our Church')
    expect(defaultOf('why.text')).toBe(
      'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a ' +
        'congregation of men and women who have believed in Jesus Christ and proclaim him to the ' +
        'world.',
    )
    expect(defaultOf('who.text')).toBe(
      'We are a multigenerational community of believers from all walks of life who love to live ' +
        'in community.',
    )
    expect(defaultOf('constitution.label')).toBe('Read Our Constitution')
    expect(defaultOf('constitution.url')).toBe(ABOUT_DEFAULTS.constitution.url)
    expect(defaultOf('cta.heading')).toBe('Looking for a church community?')
    expect(defaultOf('cta.button.label')).toBe('Get In Touch')
    expect(defaultOf('cta.button.url')).toBe('/contact')
    expect(defaultOf('services')).toBe(ABOUT_DEFAULTS.services)
    expect(defaultOf('beliefs.articles')).toBe(ABOUT_DEFAULTS.beliefs.articles)
  })

  it('has the four services of Site settings, each picked by its id, with the same names', () => {
    expect(ABOUT_DEFAULTS.services.map(({ name, service }) => ({ name, service }))).toEqual(
      DEFAULT_SERVICE_TIMES.map(({ name, id }) => ({ name, service: id })),
    )
    // What the About page's rows (and the migration that linked them) point at: never changed
    expect(DEFAULT_SERVICE_TIMES.map(({ id }) => id)).toEqual([
      'sunday-school',
      'sunday-morning-worship',
      'sunday-evening-worship',
      'wednesday-evening',
    ])
  })

  it('picks each service from the calendar, and no longer asks for a time of its own', () => {
    expect(configField('services.calendarService')).toMatchObject({ type: 'text' })
    // Its Site settings service is no longer needed, so a row can be saved without one
    const service = configField('services.service')
    expect(service).not.toHaveProperty('required')
    expect(service).not.toHaveProperty('validate')
    expect(service).toMatchObject({
      type: 'text',
      admin: {
        components: {
          Field: '@/AboutPage/SiteServiceAdmin#SiteServiceField',
          Diff: '@/AboutPage/SiteServiceAdmin#SiteServiceDiff',
        },
      },
    })
    // Its own time is gone: the time is only ever Site settings'
    expect(() => configField('services.time')).toThrow('No field services.time')
  })

  it('takes each service’s name from Site settings, unless the row gives its own', () => {
    const name = configField('services.name')
    expect(name).toMatchObject({
      type: 'text',
      label: 'Name on the About page',
      admin: { description: 'Optional. Leave empty to use the service’s name in Site settings.' },
    })
    expect(name).not.toHaveProperty('required')
    // Under the service it overrides
    const row = configField('services') as { fields: Field[] }
    const names = row.fields.map((field) => ('name' in field ? field.name : ''))
    expect(names.indexOf('service')).toBeLessThan(names.indexOf('name'))
  })

  it('needs at least one section in “What we believe”', () => {
    expect(configField('beliefs.articles')).toMatchObject({ required: true, minRows: 1 })
  })

  it('gives each service one to three lines, and Sunday morning three', () => {
    for (const { lines } of ABOUT_DEFAULTS.services) {
      expect(lines.length).toBeGreaterThanOrEqual(1)
      expect(lines.length).toBeLessThanOrEqual(3)
    }
    expect(ABOUT_DEFAULTS.services[1].lines).toHaveLength(3)
  })

  it('has the church’s eight articles, whole, and a summary of three sentences', () => {
    expect(ABOUT_DEFAULTS.beliefs.articles.map((a) => a.title)).toEqual([
      'The One True God',
      'Scripture, the Word of God',
      'The Person and Work of the Father',
      'The Person and Work of Christ',
      'The Person and Work of the Holy Spirit',
      'Mankind: The Image of God and the Image of Christ',
      'The Church, the People of God Now and Forever',
      'Last Things: The End of the Age and the Age to Come',
    ])
    for (const { text } of ABOUT_DEFAULTS.beliefs.articles) {
      expect(text.length).toBeGreaterThan(1000)
      expect(text.length).toBeLessThanOrEqual(8000)
    }
    expect(sentences(ABOUT_DEFAULTS.beliefs.summary)).toBeLessThanOrEqual(3)
  })

  it('lets only PDFs be chosen for the constitution and the full statement', () => {
    for (const path of ['constitution.file', 'beliefs.fullStatement']) {
      expect(configField(path)).toMatchObject({
        type: 'upload',
        relationTo: 'media',
        filterOptions: { mimeType: { equals: 'application/pdf' } },
      })
    }
  })
})

describe('the About page global on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let data: typeof import('@/AboutPage/data')
  const password = 'about-page-test-password'
  const ED = 'Ed Editor (editor@example.test)'

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('about-page'))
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
    data = await import('@/AboutPage/data')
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
  const errorsOf = async (saving: Promise<unknown>) => {
    const error = (await saving.then(
      () => null,
      (err: unknown) => err,
    )) as { data?: { errors?: { message: string; path: string }[] } } | null
    expect(error, 'the save should have been turned down').not.toBeNull()
    return error?.data?.errors ?? []
  }
  const publish = (doc: Partial<AboutPage>) =>
    payload.updateGlobal({
      slug: 'about-page',
      data: { ...doc, _status: 'published' },
      ...asEditor(),
    })
  const saveDraft = (doc: Partial<AboutPage>) =>
    payload.updateGlobal({ slug: 'about-page', data: doc, draft: true, ...asEditor() })
  const read = (draft = false, user: User | null = null) =>
    payload.findGlobal({ slug: 'about-page', draft, overrideAccess: false, user })
  const newestEntry = async () =>
    (
      await payload.find({
        collection: 'activity',
        where: { itemType: { equals: 'about-page' } },
        sort: '-id',
        limit: 1,
        depth: 0,
      })
    ).docs[0] as ActivityEntry | undefined
  const entryCount = async () =>
    (await payload.count({ collection: 'activity', where: { itemType: { equals: 'about-page' } } }))
      .totalDocs

  // Run first: nothing is saved yet
  it('shows visitors the defaults until it is first published', async () => {
    const visitor = await read()
    expect(visitor.updatedAt).toBeUndefined()
    expect(visitor.hero).toBeUndefined()
    expect(data.withAboutDefaults(visitor)).toEqual(ABOUT_DEFAULTS)
    expect(data.withAboutDefaults(await data.getAboutPage())).toEqual(ABOUT_DEFAULTS)
  })

  // The weekly services the calendar refresh saves (src/google/weeklyServices.ts), which the pages
  // read while Google can't be: here it never can be
  const saveCalendar = (services: WeeklyService[]) =>
    payload.kv.set(WEEKLY_SERVICES_KEY, { savedAt: new Date().toISOString(), services })

  // Also before anything is saved, and before the website has read the church's calendar
  it('shows each service’s title without a time until the calendar is read, then its day and time there', async () => {
    let content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services.map(({ name, when }) => [name, when])).toEqual([
      ['Sunday School', ''],
      ['Morning Worship', ''],
      ['Evening Worship', ''],
      ['Bible Study and Prayer Meeting', ''],
    ])
    // Kept for the tests after this one
    await saveCalendar(CALENDAR)
    content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services.map(({ name, when }) => [name, when])).toEqual([
      ['Sunday School', `Sun${NBSP}9:45${NBSP}am`],
      ['Morning Worship', `Sun${NBSP}11:00${NBSP}am`],
      ['Evening Worship', `Sun${NBSP}6:00${NBSP}pm`],
      ['Bible Study and Prayer Meeting', `Wed${NBSP}6:30${NBSP}pm`],
    ])
  })

  it('turns down a service with the wrong number of lines', async () => {
    const service = ABOUT_DEFAULTS.services[0]
    expect(await errorsOf(publish({ services: [{ ...service, lines: [] }] }))).toEqual([
      expect.objectContaining({ path: 'services.0.lines' }),
    ])
    const four = ['a', 'b', 'c', 'd'].map((text) => ({ text }))
    expect(await errorsOf(publish({ services: [{ ...service, lines: four }] }))).toEqual([
      expect.objectContaining({ path: 'services.0.lines' }),
    ])
  })

  it('turns down an empty “What we believe”', async () => {
    expect(
      await errorsOf(publish({ beliefs: { ...ABOUT_DEFAULTS.beliefs, articles: [] } })),
    ).toEqual([expect.objectContaining({ path: 'beliefs.articles' })])
  })

  it('shows the published rows’ services in their order, as the calendar has them', async () => {
    await publish({ services: [row(WEDNESDAY), row(SCHOOL)] })
    const content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services.map(({ name, when, photo }) => [name, when, photo])).toEqual([
      ['Bible Study and Prayer Meeting', `Wed${NBSP}6:30${NBSP}pm`, BUILT_IN.services[3]],
      ['Sunday School', `Sun${NBSP}9:45${NBSP}am`, BUILT_IN.services[0]],
    ])
    // Back as it was, for the tests after this one
    await publish({ services: ABOUT_DEFAULTS.services })
  })

  it('takes a constitution address only over https', async () => {
    for (const url of ['ftp://x', 'javascript:alert(1)', '/constitution', 'http://example.org']) {
      expect(
        await errorsOf(publish({ constitution: { label: 'Read Our Constitution', url } })),
        url,
      ).toEqual([expect.objectContaining({ path: 'constitution.url' })])
    }
  })

  it('takes only a PDF for the constitution', async () => {
    const now = new Date().toISOString()
    const jpeg = (await payload.db.create({
      collection: 'media',
      data: { filename: 'p.jpg', mimeType: 'image/jpeg', createdAt: now, updatedAt: now },
    })) as Media
    expect(
      await errorsOf(publish({ constitution: { label: 'Read Our Constitution', file: jpeg.id } })),
    ).toEqual([expect.objectContaining({ path: 'constitution.file' })])
  })

  it('publishes for everyone, refreshes the About page at once, and records it', async () => {
    await publish({ hero: { heading: 'Version A' } })
    expect((await read()).hero?.heading).toBe('Version A')
    // The rest is the defaults, filled in by the admin
    expect((await read()).services?.map(({ name }) => name)).toEqual(
      ABOUT_DEFAULTS.services.map(({ name }) => name),
    )
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_about-page', { expire: 0 })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/about')
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      itemType: 'about-page',
      title: 'About page',
      who: ED,
      audience: 'editors',
    })
  })

  it('keeps a draft to those whose roles read it, and leaves the site as it was', async () => {
    const before = await entryCount()
    await saveDraft({ hero: { heading: 'Version B' } })
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect(nextCache.revalidatePath).not.toHaveBeenCalled()

    expect((await read()).hero?.heading).toBe('Version A')
    expect((await read(true)).hero?.heading).toBe('Version A')
    expect((await data.findAboutPage(payload)).hero?.heading).toBe('Version A')
    const rest = await api('/globals/about-page?draft=true')
    expect(((await rest.json()) as AboutPage).hero?.heading).toBe('Version A')
    expect((await read(true, editor)).hero?.heading).toBe('Version B')
    expect((await data.findAboutPage(payload, editor)).hero?.heading).toBe('Version B')
    expect(await entryCount()).toBe(before + 1)
    expect(await newestEntry()).toMatchObject({ action: 'savedDraft' })
  })

  it('doesn’t record the live preview’s autosaves', async () => {
    const before = await entryCount()
    const autosave = await api(
      '/globals/about-page?draft=true&autosave=true',
      { method: 'POST', body: JSON.stringify({ who: { text: 'Typing a new line…' } }) },
      true,
    )
    expect(autosave.status).toBe(200)
    expect(await entryCount()).toBe(before)
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect((await read(true, editor)).who?.text).toBe('Typing a new line…')
    expect((await read()).who?.text).toBe(ABOUT_DEFAULTS.who.text)
  })

  it('shows an editor’s draft’s services in the preview, with their times from the calendar', async () => {
    await saveDraft({ services: [row(EVENING), row(MORNING)] })
    const preview = await data.getAboutContent({ photos: BUILT_IN, previewUser: editor })
    expect(preview.services.map(({ name, when }) => [name, when])).toEqual([
      ['Evening Worship', `Sun${NBSP}6:00${NBSP}pm`],
      ['Morning Worship', `Sun${NBSP}11:00${NBSP}am`],
    ])
    // Visitors still see the published rows
    expect((await data.getAboutContent({ photos: BUILT_IN })).services).toHaveLength(4)
    await saveDraft({ services: ABOUT_DEFAULTS.services })
  })

  it('can be changed only by those with the Pages role', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'about-page',
        data: { who: { text: 'Vandalized' } },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const rest = await api('/globals/about-page', {
      method: 'POST',
      body: JSON.stringify({ who: { text: 'Vandalized' } }),
    })
    expect(rest.status).toBe(403)
  })

  it('makes the sections’ content: the PDF wins over the address, and neither means no button', async () => {
    const now = new Date().toISOString()
    const pdf = (await payload.db.create({
      collection: 'media',
      data: {
        filename: 'constitution.pdf',
        mimeType: 'application/pdf',
        url: '/api/media/file/constitution.pdf',
        createdAt: now,
        updatedAt: now,
      },
    })) as Media
    const photo = (await payload.db.create({
      collection: 'media',
      data: {
        alt: ' The sanctuary ',
        filename: 'room.jpg',
        mimeType: 'image/jpeg',
        url: '/api/media/file/room.jpg',
        focalX: 40,
        focalY: 60,
        createdAt: now,
        updatedAt: now,
      },
    })) as Media

    await publish({
      hero: { heading: 'Welcome', photo: photo.id },
      constitution: { label: 'Read Our Constitution', file: pdf.id, url: 'https://example.org/c' },
    })
    let content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.hero.photo).toMatchObject({ alt: 'The sanctuary', position: '40% 60%' })
    expect(content.constitution).toEqual({
      label: 'Read Our Constitution',
      href: '/api/media/file/constitution.pdf',
      isFile: true,
    })
    // Four built-in photos, in order, for the four default services
    expect(content.services.map((s) => s.photo)).toEqual(BUILT_IN.services)
    // The calendar's days and times, as the site writes them, with no-break spaces
    expect(content.services.map((s) => s.when)).toEqual([
      `Sun${NBSP}9:45${NBSP}am`,
      `Sun${NBSP}11:00${NBSP}am`,
      `Sun${NBSP}6:00${NBSP}pm`,
      `Wed${NBSP}6:30${NBSP}pm`,
    ])
    expect(content.beliefs.articles).toHaveLength(8)
    expect(content.beliefs.articles[0].paragraphs).toHaveLength(3)
    expect(content.beliefs.fullStatement).toBeNull()
    expect(content.cta).toEqual({
      heading: 'Looking for a church community?',
      button: { label: 'Get In Touch', href: '/contact' },
    })

    await publish({
      constitution: { label: 'Read Our Constitution', file: null, url: 'https://example.org/c' },
    })
    content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.constitution).toEqual({
      label: 'Read Our Constitution',
      href: 'https://example.org/c',
      isFile: false,
    })

    await publish({ constitution: { label: 'Read Our Constitution', file: null, url: '' } })
    content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.constitution).toBeNull()
  })

  it('follows a rename or a new time on the calendar, and leaves out a service no longer there', async () => {
    // Sunday School moved to 9:30, Morning Worship renamed, and the Wednesday service stopped
    await saveCalendar([
      service('Sunday School', 0, '09:30'),
      service('Lord’s Day Worship', 0, '11:00'),
      EVENING,
    ])
    try {
      const content = await data.getAboutContent({ photos: BUILT_IN })
      expect(content.services.map(({ name, when }) => [name, when])).toEqual([
        ['Sunday School', `Sun${NBSP}9:30${NBSP}am`],
        ['Lord’s Day Worship', `Sun${NBSP}11:00${NBSP}am`],
        ['Evening Worship', `Sun${NBSP}6:00${NBSP}pm`],
      ])
      // Each keeps its own lines and photo
      expect(content.services.map(({ lines, photo }) => [lines, photo])).toEqual(
        ABOUT_DEFAULTS.services
          .slice(0, 3)
          .map(({ lines }, n) => [lines.map(({ text }) => text), BUILT_IN.services[n]]),
      )
    } finally {
      // Back as it was, for the tests after this one
      await saveCalendar(CALENDAR)
    }
  })

  it('can be unpublished, which puts the defaults back on the site', async () => {
    const unpublish = await api(
      '/globals/about-page',
      { method: 'POST', body: JSON.stringify({ _status: 'draft' }) },
      true,
    )
    expect(unpublish.status).toBe(200)
    expect(await newestEntry()).toMatchObject({ action: 'unpublished', title: 'About page' })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/about')
    expect(data.withAboutDefaults(await data.getAboutPage())).toEqual(ABOUT_DEFAULTS)
  })
})

describe('the sections’ content from plain data', () => {
  const PRAYER = service('Prayer', 4, '19:00')
  const YOUTH = service('Youth Group', 5, '19:00')
  const content = async (
    services: AboutPage['services'],
    weekly: WeeklyService[] | null = [...CALENDAR, PRAYER, YOUTH],
  ) => {
    const data = await import('@/AboutPage/data')
    return data.toAboutContent({ about: { ...ABOUT_DEFAULTS, services }, weekly, photos: BUILT_IN })
      .services
  }

  it('gives each row its service’s title, day and time from the calendar, in the rows’ order', async () => {
    const shown = await content(ABOUT_DEFAULTS.services)
    expect(shown.map(({ name, when }) => [name, when])).toEqual([
      ['Sunday School', `Sun${NBSP}9:45${NBSP}am`],
      ['Morning Worship', `Sun${NBSP}11:00${NBSP}am`],
      ['Evening Worship', `Sun${NBSP}6:00${NBSP}pm`],
      ['Bible Study and Prayer Meeting', `Wed${NBSP}6:30${NBSP}pm`],
    ])
    // Whatever order the calendar lists them in
    expect(await content(ABOUT_DEFAULTS.services, [...CALENDAR].reverse())).toEqual(shown)
    // Each with its own lines
    expect(shown.map(({ lines }) => lines.length)).toEqual([1, 3, 1, 1])
  })

  it('cycles the built-in photos for a fifth service, and breaks paragraphs at blank lines', async () => {
    const five = await content([...ABOUT_DEFAULTS.services, row(PRAYER)])
    expect(five).toHaveLength(5)
    expect(five[4]).toMatchObject({ name: 'Prayer', when: `Thu${NBSP}7:00${NBSP}pm` })
    expect(five[4].photo).toBe(BUILT_IN.services[0])
    // Reordered or removed rows keep their own photos
    const [school, morning, , wednesday] = ABOUT_DEFAULTS.services
    expect((await content([wednesday, morning])).map(({ photo }) => photo)).toEqual([
      BUILT_IN.services[3],
      BUILT_IN.services[1],
    ])
    // Delete one default and add another: all four photos stay different
    expect(
      (await content([school, morning, wednesday, row(YOUTH)])).map(({ photo }) => photo),
    ).toEqual([
      BUILT_IN.services[0],
      BUILT_IN.services[1],
      BUILT_IN.services[3],
      BUILT_IN.services[2],
    ])
    expect(paragraphsOf('One.\n\nTwo\nlines.\n\n\nThree.')).toEqual([
      'One.',
      'Two lines.',
      'Three.',
    ])
  })

  it('follows a rename or a new time on the calendar, keeping each photo with its service', async () => {
    const shown = await content(ABOUT_DEFAULTS.services, [
      // Renamed, at the same day and time
      service('Lord’s Day Worship', 0, '11:00'),
      // The same title at a new time, and on a new day
      service('Evening Worship', 0, '17:00'),
      service('Bible Study and Prayer Meeting', 4, '18:30'),
      SCHOOL,
    ])
    expect(shown.map(({ name, when, photo }) => [name, when, photo])).toEqual([
      ['Sunday School', `Sun${NBSP}9:45${NBSP}am`, BUILT_IN.services[0]],
      ['Lord’s Day Worship', `Sun${NBSP}11:00${NBSP}am`, BUILT_IN.services[1]],
      ['Evening Worship', `Sun${NBSP}5:00${NBSP}pm`, BUILT_IN.services[2]],
      ['Bible Study and Prayer Meeting', `Thu${NBSP}6:30${NBSP}pm`, BUILT_IN.services[3]],
    ])
  })

  it('leaves out a row whose service is gone, a repeat, and one with none picked', async () => {
    const [school, morning, evening, wednesday] = ABOUT_DEFAULTS.services
    const shown = await content(
      [
        school,
        // Renamed and moved at once: the lookup can't tell it from a service that stopped
        { ...morning, calendarService: serviceKey(service('Choir', 2, '19:00')) },
        evening,
        // Picked twice: shown for the first row only
        { ...evening, lines: [{ text: 'Again.' }] },
        { ...wednesday, calendarService: null },
        { ...wednesday, calendarService: '' },
      ],
      [SCHOOL, EVENING, WEDNESDAY],
    )
    // No nameless heading, and each service once: the rest wait for an editor to pick another
    expect(shown.map(({ name, lines }) => [name, lines])).toEqual([
      ['Sunday School', ['Join us for thought-provoking conversation on the week’s Scripture.']],
      ['Evening Worship', ['Join us for songs, fellowship and prayer.']],
    ])
  })

  it('keeps the others’ photos where they were when a row is left out', async () => {
    const [school, morning] = ABOUT_DEFAULTS.services
    const photos = async (weekly: WeeklyService[]) =>
      Object.fromEntries(
        (await content([school, morning, row(YOUTH), row(PRAYER)], weekly)).map(
          ({ name, photo }) => [name, photo],
        ),
      )
    // Youth Group and Prayer take the photos no other service was made for, in order
    expect(await photos([SCHOOL, MORNING, YOUTH, PRAYER])).toEqual({
      'Sunday School': BUILT_IN.services[0],
      'Morning Worship': BUILT_IN.services[1],
      'Youth Group': BUILT_IN.services[2],
      Prayer: BUILT_IN.services[3],
    })
    // Morning Worship no longer on the calendar: the others keep theirs
    expect(await photos([SCHOOL, YOUTH, PRAYER])).toEqual({
      'Sunday School': BUILT_IN.services[0],
      'Youth Group': BUILT_IN.services[2],
      Prayer: BUILT_IN.services[3],
    })
  })

  it('shows the titles the rows stored, without times, while the calendar was never read', async () => {
    const [school, morning, evening] = ABOUT_DEFAULTS.services
    const unread = await content(
      [morning, { ...school, calendarService: null }, evening, morning, school],
      null,
    )
    // Each once, and a row with no service left out, as when the calendar is read
    expect(unread.map(({ name, when, photo }) => [name, when, photo])).toEqual([
      ['Morning Worship', '', BUILT_IN.services[1]],
      ['Evening Worship', '', BUILT_IN.services[2]],
      ['Sunday School', '', BUILT_IN.services[0]],
    ])
  })

  // Why we exist and Who we are get theirs from Paragraphs, where they're drawn
  it('gives its headings, names, lines, articles and buttons curly quotes, as the site shows words', async () => {
    const data = await import('@/AboutPage/data')
    const hour = service("Children's Hour", 0, '09:45')
    const shown = data.toAboutContent({
      about: {
        ...ABOUT_DEFAULTS,
        hero: { heading: "About God's People" },
        services: [row(hour, [{ text: 'We sing "Jesus Loves Me."' }])],
        beliefs: {
          summary: "We believe God's Word.",
          articles: [{ title: "The Lord's Supper", text: 'We "remember" him.\n\nUntil he comes.' }],
        },
        constitution: { label: "Read Our Church's Constitution", url: 'https://example.com/it' },
        cta: {
          heading: "Looking for a church? We'd love to meet you.",
          button: { label: "Let's Talk", url: '/contact' },
        },
      },
      weekly: [hour],
      photos: BUILT_IN,
    })
    expect(shown.hero.heading).toBe('About God’s People')
    expect(shown.services.map(({ name, lines }) => [name, lines])).toEqual([
      ['Children’s Hour', ['We sing “Jesus Loves Me.”']],
    ])
    expect(shown.beliefs).toMatchObject({
      summary: 'We believe God’s Word.',
      articles: [
        { title: 'The Lord’s Supper', paragraphs: ['We “remember” him.', 'Until he comes.'] },
      ],
    })
    expect(shown.constitution?.label).toBe('Read Our Church’s Constitution')
    expect(shown.cta).toEqual({
      heading: 'Looking for a church? We’d love to meet you.',
      button: { label: 'Let’s Talk', href: '/contact' },
    })
  })
})

describe('picking a service in the admin', () => {
  const services = siteServicesOf({ serviceTimes: DEFAULT_SERVICE_TIMES })

  it('lists Site settings’ services with their days and times, leaving out any without a name', () => {
    expect(services.map(({ id, name, when }) => [id, name, when])).toEqual([
      ['sunday-school', 'Sunday School', 'Sunday, 9:45\u00a0am'],
      ['sunday-morning-worship', 'Sunday Morning Worship', 'Sunday, 11:00\u00a0am'],
      ['sunday-evening-worship', 'Sunday Evening Worship', 'Sunday, 6:00\u00a0pm'],
      [
        'wednesday-evening',
        'Wednesday Evening Bible Study and Prayer Meeting',
        'Wednesday, 6:30\u00a0pm',
      ],
    ])
    expect(
      siteServicesOf({ serviceTimes: [{ id: 'a', name: ' ', day: 'sunday', time: '9 am' }] }),
    ).toEqual([])
    expect(siteServicesOf(null)).toEqual([])
  })

  it('says under the list, and in the row’s label, what time the page shows, or what to do', () => {
    expect(serviceNote(services, 'sunday-school')).toBe(
      'Time on the site: Sunday, 9:45\u00a0am, from Site settings. To change it, change the service there.',
    )
    expect(serviceNote(services, null)).toBe(
      'Pick the service this row is about. The page shows its day and time from Site settings.',
    )
    expect(serviceNote(services, 'gone')).toBe(
      'This row’s service is no longer in Site settings, so the page shows no time for it, and leaves the row out if it has no name of its own. Pick one from the list.',
    )
    expect(serviceNote([], null)).toMatch(/^Site settings has no services yet/)

    expect(serviceRowLabel({ name: 'Sunday School', service: 'sunday-school' }, services)).toBe(
      'Sunday School: Sunday, 9:45\u00a0am',
    )
    expect(serviceRowLabel({ name: 'Prayer', service: null }, services)).toBe(
      'Prayer: no time, pick its service',
    )
    expect(serviceRowLabel({}, services, 2)).toBe('Service 2: no time, pick its service')
    // A row with no name of its own is labeled as the page names it: by its service
    expect(serviceRowLabel({ name: ' ', service: 'sunday-school' }, services, 1)).toBe(
      'Sunday School: Sunday, 9:45\u00a0am',
    )
    expect(serviceRowLabel({ name: null, service: 'gone' }, services, 3)).toBe(
      'Service 3: no time, pick its service',
    )
  })

  it('names a row’s service by name, not by id, in the list and when comparing versions', () => {
    expect(serviceChoice(services, 'sunday-school')).toBe('Sunday School (Sunday, 9:45\u00a0am)')
    expect(serviceChoice(services, '6b2363451c7f06758396ec39')).toBe(
      'A service no longer in Site settings',
    )
    expect(serviceChoice(services, null)).toBe('')
    expect(serviceChoice(services, '')).toBe('')
  })
})
