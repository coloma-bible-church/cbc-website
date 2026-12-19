// @vitest-environment node
import type { StaticImageData } from 'next/image'
import { handleEndpoints, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { AboutPage as AboutPageConfig } from '@/AboutPage/config'
import type { AboutBuiltInPhotos } from '@/AboutPage/data'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import {
  SERVICE_ERRORS,
  serviceChoice,
  serviceNote,
  serviceRowLabel,
  siteServicesOf,
} from '@/AboutPage/siteServices'
import type { AboutPage, ActivityEntry, Media, SiteSetting, User } from '@/payload-types'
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

  it('picks each service from Site settings, and no longer asks for a time of its own', () => {
    expect(configField('services.service')).toMatchObject({
      type: 'text',
      required: true,
      admin: {
        components: {
          Field: '@/AboutPage/SiteServiceAdmin#SiteServiceField',
          Diff: '@/AboutPage/SiteServiceAdmin#SiteServiceDiff',
        },
      },
    })
    // Kept, unread, until a later release drops its column
    const time = configField('services.time')
    expect(time).toMatchObject({ type: 'text', admin: { hidden: true } })
    expect(time).not.toHaveProperty('required')
    expect(time).not.toHaveProperty('validate')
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

  // Also before anything is saved: Site settings too shows its defaults
  it('shows each service’s day and time from Site settings, before either is first saved', async () => {
    const content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services.map(({ name, when }) => [name, when])).toEqual([
      ['Sunday School', 'Sunday, 9:45\u00a0am'],
      ['Sunday Morning Worship', 'Sunday, 11:00\u00a0am'],
      ['Sunday Evening Worship', 'Sunday, 6:00\u00a0pm'],
      ['Wednesday Evening Bible Study and Prayer Meeting', 'Wednesday, 6:30\u00a0pm'],
    ])
  })

  it('turns down a service with no service, or the wrong number of lines', async () => {
    const service = ABOUT_DEFAULTS.services[0]
    for (const missing of ['', null]) {
      expect(
        await errorsOf(publish({ services: [{ ...service, service: missing as string }] })),
      ).toEqual([
        expect.objectContaining({ path: 'services.0.service', message: SERVICE_ERRORS.none }),
      ])
    }
    expect(
      await errorsOf(publish({ services: [{ ...service, service: 'no-such-service' }] })),
    ).toEqual([
      expect.objectContaining({ path: 'services.0.service', message: SERVICE_ERRORS.gone }),
    ])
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

  it('names a service as Site settings does when its own name is left empty', async () => {
    const [school, ...rest] = ABOUT_DEFAULTS.services
    await publish({ services: [{ ...school, name: '' }, ...rest] })
    const saved = (await read()).services!
    expect(saved[0].name ?? '').toBe('')
    const content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services[0]).toMatchObject({
      name: 'Sunday School',
      when: 'Sunday, 9:45\u00a0am',
      photo: BUILT_IN.services[0],
    })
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
    // Site settings' days and times, as the site writes them, with a no-break space before am or pm
    expect(content.services.map((s) => s.when)).toEqual([
      'Sunday, 9:45\u00a0am',
      'Sunday, 11:00\u00a0am',
      'Sunday, 6:00\u00a0pm',
      'Wednesday, 6:30\u00a0pm',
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

  it('keeps each service through a rename in Site settings, and leaves out a deleted one’s time', async () => {
    const settings = { slug: 'site-settings', context: { disableRevalidate: true } } as const
    // Site settings as the admin first saves it: the defaults keep their ids
    const unsaved = await payload.findGlobal({ slug: 'site-settings' })
    await payload.updateGlobal({ ...settings, data: { serviceTimes: unsaved.serviceTimes } })
    const saved = (await payload.findGlobal({ slug: 'site-settings' })).serviceTimes!
    expect(saved.map(({ id }) => id)).toEqual(DEFAULT_SERVICE_TIMES.map(({ id }) => id))

    // Sunday School renamed and moved, and the Wednesday service deleted
    const [school, morning, evening] = saved
    await payload.updateGlobal({
      ...settings,
      data: {
        serviceTimes: [
          { ...school, name: 'Sunday Bible Classes', time: '9:30 am' },
          morning,
          evening,
        ],
      },
    })
    const content = await data.getAboutContent({ photos: BUILT_IN })
    expect(content.services.map(({ name, when }) => [name, when])).toEqual([
      ['Sunday School', 'Sunday, 9:30\u00a0am'],
      ['Sunday Morning Worship', 'Sunday, 11:00\u00a0am'],
      ['Sunday Evening Worship', 'Sunday, 6:00\u00a0pm'],
      // Its time left out, and the rest of the page as it was
      ['Wednesday Evening Bible Study and Prayer Meeting', ''],
    ])
    expect(content.services[3].lines).toEqual(['Join us for Bible study and prayer.'])

    // The admin says so, and publishing the page again asks for another service
    const services = siteServicesOf(await payload.findGlobal({ slug: 'site-settings' }))
    const rows = (await read()).services!
    expect(rows.map((row) => serviceRowLabel(row, services))).toEqual([
      'Sunday School: Sunday, 9:30\u00a0am',
      'Sunday Morning Worship: Sunday, 11:00\u00a0am',
      'Sunday Evening Worship: Sunday, 6:00\u00a0pm',
      'Wednesday Evening Bible Study and Prayer Meeting: no time, pick its service',
    ])
    expect(serviceNote(services, rows[0].service)).toBe(
      'Time on the site: Sunday, 9:30\u00a0am, from Site settings. To change it, change the service there.',
    )
    expect(serviceNote(services, rows[3].service)).toMatch(/^This row’s service is no longer in/)
    expect(await errorsOf(publish({ services: rows }))).toEqual([
      expect.objectContaining({ path: 'services.3.service', message: SERVICE_ERRORS.gone }),
    ])
    await publish({ services: [...rows.slice(0, 3), { ...rows[3], service: evening.id! }] })
    expect((await data.getAboutContent({ photos: BUILT_IN })).services[3].when).toBe(
      'Sunday, 6:00\u00a0pm',
    )

    // Back as they were, for the tests after this one
    await payload.updateGlobal({ ...settings, data: { serviceTimes: saved } })
    await publish({ services: ABOUT_DEFAULTS.services })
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
  // Site settings' services as an editor saved them: one added, with an id Payload made up
  const settings: Pick<SiteSetting, 'serviceTimes'> = {
    serviceTimes: [
      ...DEFAULT_SERVICE_TIMES,
      { id: '6b2363451c7f06758396ec39', name: 'Prayer', day: 'thursday', time: '7 pm' },
    ],
  }

  it('cycles the built-in photos for a fifth service, and breaks paragraphs at blank lines', async () => {
    const data = await import('@/AboutPage/data')
    const five = [
      ...ABOUT_DEFAULTS.services,
      { name: 'Prayer', service: '6b2363451c7f06758396ec39', lines: [{ text: 'Pray.' }] },
    ]
    const content = data.toAboutContent({
      about: { ...ABOUT_DEFAULTS, services: five },
      settings,
      photos: BUILT_IN,
    })
    expect(content.services).toHaveLength(5)
    expect(content.services[4].photo).toBe(BUILT_IN.services[0])
    expect(content.services[4].when).toBe('Thursday, 7:00\u00a0pm')
    // Reordered or removed rows keep their own photos
    const moved = data.toAboutContent({
      about: {
        ...ABOUT_DEFAULTS,
        services: [ABOUT_DEFAULTS.services[3], ABOUT_DEFAULTS.services[1]],
      },
      settings,
      photos: BUILT_IN,
    })
    expect(moved.services.map((service) => service.photo)).toEqual([
      BUILT_IN.services[3],
      BUILT_IN.services[1],
    ])
    // Delete one default and add another: all four photos stay different
    const swapped = data.toAboutContent({
      about: {
        ...ABOUT_DEFAULTS,
        services: [
          ABOUT_DEFAULTS.services[0],
          ABOUT_DEFAULTS.services[1],
          ABOUT_DEFAULTS.services[3],
          { name: 'Youth Group', service: '6b2363451c7f06758396ec39', lines: [] },
        ],
      },
      settings,
      photos: BUILT_IN,
    })
    expect(swapped.services.map((service) => service.photo)).toEqual([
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

  it('gives each service its Site settings service’s day and time, by id, and none without one', async () => {
    const data = await import('@/AboutPage/data')
    const [school] = ABOUT_DEFAULTS.services
    const whens = (services: AboutPage['services'], saved: typeof settings | null = settings) =>
      data
        .toAboutContent({
          about: { ...ABOUT_DEFAULTS, services },
          settings: saved,
          photos: BUILT_IN,
        })
        .services.map(({ when }) => when)
    expect(whens([school, { ...school, service: '6b2363451c7f06758396ec39' }])).toEqual([
      'Sunday, 9:45\u00a0am',
      'Thursday, 7:00\u00a0pm',
    ])
    // Its own name doesn't matter: the id does
    expect(whens([{ ...school, name: 'Prayer' }])).toEqual(['Sunday, 9:45\u00a0am'])
    // Nor does it for the built-in photo: a renamed Sunday School keeps Sunday School's
    const renamed = data.toAboutContent({
      about: { ...ABOUT_DEFAULTS, services: [{ ...school, name: 'Bible Classes' }] },
      settings,
      photos: BUILT_IN,
    })
    expect(renamed.services[0]).toMatchObject({
      name: 'Bible Classes',
      photo: BUILT_IN.services[0],
    })
    // Not picked, or no longer in Site settings, or no Site settings to read
    expect(
      whens([
        { ...school, service: '' },
        { ...school, service: 'gone' },
      ]),
    ).toEqual(['', ''])
    expect(whens([school], null)).toEqual([''])
  })

  it('names each service by its own name, else by its Site settings service’s', async () => {
    const data = await import('@/AboutPage/data')
    const [school, morning] = ABOUT_DEFAULTS.services
    const names = (services: AboutPage['services']) =>
      data
        .toAboutContent({ about: { ...ABOUT_DEFAULTS, services }, settings, photos: BUILT_IN })
        .services.map(({ name }) => name)
    expect(
      names([
        { ...school, name: null },
        { ...morning, name: '  ' },
        { ...school, service: '6b2363451c7f06758396ec39', name: undefined },
        { ...morning, name: ' Lord’s Day Worship ' },
      ]),
    ).toEqual(['Sunday School', 'Sunday Morning Worship', 'Prayer', 'Lord’s Day Worship'])
  })

  it('leaves out a row with no name of its own whose service is gone, keeping the others’ photos', async () => {
    const data = await import('@/AboutPage/data')
    const [school, morning, evening] = ABOUT_DEFAULTS.services
    const prayer = { name: '', service: '6b2363451c7f06758396ec39', lines: [] }
    const rows = (first: NonNullable<AboutPage['services']>[number]) => [
      first,
      { ...morning, name: 'Lord’s Day Worship', service: 'gone' },
      { ...evening, name: '' },
      prayer,
    ]
    const content = (services: AboutPage['services']) =>
      data.toAboutContent({ about: { ...ABOUT_DEFAULTS, services }, settings, photos: BUILT_IN })
        .services
    const gone = content(rows({ ...school, name: '', service: 'gone' }))
    // No nameless heading: the row is left out until an editor picks another service. One with a
    // name of its own stays, without a time.
    expect(gone.map(({ name, when }) => [name, when])).toEqual([
      ['Lord’s Day Worship', ''],
      ['Sunday Evening Worship', 'Sunday, 6:00\u00a0pm'],
      ['Prayer', 'Thursday, 7:00\u00a0pm'],
    ])
    expect(content([{ ...school, name: null, service: 'gone' }])).toEqual([])
    // The others' photos are the ones they have with that row's service picked again
    const picked = content(rows({ ...school, name: '' }))
    expect(picked[0].name).toBe('Sunday School')
    expect(gone.map(({ photo }) => photo)).toEqual(picked.slice(1).map(({ photo }) => photo))
  })

  it('keeps the built-in photos with Site settings’ services saved before their ids were fixed', async () => {
    const data = await import('@/AboutPage/data')
    // Site settings saved with ids Payload made up, as the live site's were, and services named as
    // the defaults, whatever their case or spaces
    const made = (n: number) => `6b23634${n}1c7f06758396ec39`
    const saved: Pick<SiteSetting, 'serviceTimes'> = {
      serviceTimes: [
        ...DEFAULT_SERVICE_TIMES.map((service, n) => ({ ...service, id: made(n) })),
        { id: made(9), name: ' sunday school ', day: 'sunday', time: '9:45 am' },
      ],
    }
    const [school, morning, evening, wednesday] = ABOUT_DEFAULTS.services
    const photosOf = (services: AboutPage['services']) =>
      data
        .toAboutContent({
          about: { ...ABOUT_DEFAULTS, services },
          settings: saved,
          photos: BUILT_IN,
        })
        .services.map(({ photo }) => photo)
    // Reordered, and the rows renamed on the About page
    expect(
      photosOf([
        { ...wednesday, service: made(3), name: 'Prayer Meeting' },
        { ...school, service: made(0), name: '' },
        { ...morning, service: made(1) },
        { ...evening, service: made(2), name: 'Evening' },
      ]),
    ).toEqual([3, 0, 1, 2].map((n) => BUILT_IN.services[n]))
    // Deleting a row doesn't move the others'; a name differing only in case or spaces still matches
    expect(
      photosOf([
        { ...evening, service: made(2) },
        { ...school, service: made(9), name: null },
      ]),
    ).toEqual([BUILT_IN.services[2], BUILT_IN.services[0]])
    // A service Site settings no longer has goes by the row's own name
    expect(photosOf([{ ...wednesday, service: 'gone' }])).toEqual([BUILT_IN.services[3]])
  })

  // Why we exist and Who we are get theirs from Paragraphs, where they're drawn
  it('gives its headings, names, lines, articles and buttons curly quotes, as the site shows words', async () => {
    const data = await import('@/AboutPage/data')
    const [school] = ABOUT_DEFAULTS.services
    const content = data.toAboutContent({
      about: {
        ...ABOUT_DEFAULTS,
        hero: { heading: "About God's People" },
        services: [
          { ...school, name: "Children's Hour", lines: [{ text: 'We sing "Jesus Loves Me."' }] },
        ],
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
      settings,
      photos: BUILT_IN,
    })
    expect(content.hero.heading).toBe('About God’s People')
    expect(content.services.map(({ name, lines }) => [name, lines])).toEqual([
      ['Children’s Hour', ['We sing “Jesus Loves Me.”']],
    ])
    expect(content.beliefs).toMatchObject({
      summary: 'We believe God’s Word.',
      articles: [
        { title: 'The Lord’s Supper', paragraphs: ['We “remember” him.', 'Until he comes.'] },
      ],
    })
    expect(content.constitution?.label).toBe('Read Our Church’s Constitution')
    expect(content.cta).toEqual({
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
