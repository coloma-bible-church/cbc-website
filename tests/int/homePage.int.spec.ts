// @vitest-environment node
import type { StaticImageData } from 'next/image'
import { handleEndpoints, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { isSiteLink, LINK_ERROR } from '@/fields/siteLink'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import type { WeeklyService } from '@/events/arrange'
import { WEEKLY_SERVICES_KEY } from '@/google/weeklyServices'
import { HOME_DEFAULTS } from '@/HomePage/defaults'
import { HomePage as HomePageConfig } from '@/HomePage/config'
import type { HomeBuiltInPhotos } from '@/HomePage/data'
import type { ActivityEntry, HomePage, Media, User } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run. Saving asks Next.js to refresh
// pages, which the tests watch.
const nextCache = vi.hoisted(() => ({ revalidateTag: vi.fn(), revalidatePath: vi.fn() }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: nextCache.revalidatePath,
  revalidateTag: nextCache.revalidateTag,
}))

const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService

// The built-in photos, as src/HomePage/images gives them
const image = (src: string) => ({ src, width: 1600, height: 1200 }) as StaticImageData
const BUILT_IN: HomeBuiltInPhotos = {
  hero: { image: image('/hero.jpg'), alt: '', position: '50% 50%' },
  whatToExpect: { image: image('/expect.jpg'), alt: 'A congregation holding a hymnal' },
  community: [1, 2, 3, 4].map((n) => ({ image: image(`/strip-${n}.jpg`), alt: `Photo ${n}` })),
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
  let fields = HomePageConfig.fields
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

describe('the Home page global', () => {
  it("doesn't have its own mission statement any more: the About page's Why we exist is the one", () => {
    // Hidden and not required, so the column can stay until a later release drops it
    expect(configField('mission')).toMatchObject({ admin: { hidden: true } })
    expect(configField('mission')).not.toMatchObject({ required: true })
    const mission = HomePageConfig.fields
      .flatMap((field) => (field.type === 'tabs' ? field.tabs : []))
      .find((tab) => tab.label === 'Mission')
    expect(mission?.description).toBe(
      'This comes from About page > Why and who > Why we exist. Change it there. ' +
        'The navy band under the photo shows the About page’s published words.',
    )
    const expectTab = HomePageConfig.fields
      .flatMap((field) => (field.type === 'tabs' ? field.tabs : []))
      .find((tab) => 'name' in tab && tab.name === 'whatToExpect')
    expect(expectTab?.description).toContain('the About page’s Morning Worship lines')
  })

  it('starts with the agreed words, in the admin and on the site', () => {
    expect(defaultOf('hero.heading')).toBe('For the Glory of God')
    expect(defaultOf('hero.buttons')).toEqual([
      { label: 'Plan a Visit', url: '/about#services' },
      { label: 'Learn More', url: '/about' },
    ])
    expect(defaultOf('whatToExpect.heading')).toBe('What to Expect')
    expect(defaultOf('whatToExpect.intro')).toBe(
      'When we gather, we seek to hear from God and respond to him. You can expect:',
    )
    expect(defaultOf('whatToExpect.items')).toEqual([
      { text: 'Singing together in praise of our Lord' },
      { text: 'Praying together' },
      { text: 'Hearing God’s Word read, preached and taught' },
      { text: 'Expository, Christ-centered preaching' },
    ])
    expect(defaultOf('whatToExpect.button.label')).toBe('What We Believe')
    expect(defaultOf('whatToExpect.button.url')).toBe('/about#beliefs')
    expect(defaultOf('community.heading')).toBe('Our Community')
    expect(defaultOf('community.text')).toBe('Join us! We would love to have you.')
    expect(defaultOf('panels.bulletinHeading')).toBe('This Week’s Bulletin')
    expect(defaultOf('panels.sermonHeading')).toBe('Most Recent Sermon')
    expect(defaultOf('panels.hymnsHeading')).toBe('New Hymns')
  })

  it('lets photo fields pick only images, and says where their alt text comes from', () => {
    for (const path of ['hero.photo', 'whatToExpect.photo', 'community.photos', 'meta.image']) {
      const field = configField(path)
      expect(field).toMatchObject({
        type: 'upload',
        relationTo: 'media',
        filterOptions: { and: expect.arrayContaining([{ mimeType: { contains: 'image' } }]) },
      })
      expect((field.admin as { description?: string }).description).toMatch(
        /Alt text in Media\.( The site keeps the photo’s focal point in view; set it in Media under Edit Image\.)?$/,
      )
    }
    expect(configField('community.photos')).toMatchObject({ hasMany: true, maxRows: 4 })
  })

  it('takes a button to a page on the site or another https website, and nothing else', () => {
    for (const url of [
      '/about',
      '/about#services',
      '/',
      'https://www.youtube.com/@colomabible',
      'mailto:info@colomabible.org',
      'tel:+12694683411',
    ]) {
      expect(isSiteLink(url), url).toBe(true)
    }
    for (const url of [
      'about',
      '/ab out',
      '//evil.example',
      'http://example.com',
      'https://',
      'javascript:alert(1)',
      'www.example.com',
      '',
    ]) {
      expect(isSiteLink(url), url).toBe(false)
    }
  })
})

describe('the Home page global on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User
  let token = ''
  let data: typeof import('@/HomePage/data')
  const password = 'home-page-test-password'
  const ED = 'Ed Editor (editor@example.test)'

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('home-page'))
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
      await payload.login({
        collection: 'users',
        data: { email: 'editor@example.test', password },
      })
    ).token!
    // Loaded once Payload has its database: it reads the config as it loads
    data = await import('@/HomePage/data')
  })

  afterAll(async () => {
    await stop?.()
  })

  beforeEach(() => {
    nextCache.revalidateTag.mockClear()
    nextCache.revalidatePath.mockClear()
  })

  // The REST API, as the admin calls it (its autosaves included); null is a visitor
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
  // What the admin shows under each field a save was turned down for
  const errorsOf = async (saving: Promise<unknown>) => {
    const error = (await saving.then(
      () => null,
      (err: unknown) => err,
    )) as { data?: { errors?: { message: string; path: string }[] } } | null
    expect(error, 'the save should have been turned down').not.toBeNull()
    return error?.data?.errors ?? []
  }
  const publish = (data: Partial<HomePage>) =>
    payload.updateGlobal({
      slug: 'home-page',
      data: { ...data, _status: 'published' },
      ...asEditor(),
    })
  const saveDraft = (data: Partial<HomePage>) =>
    payload.updateGlobal({ slug: 'home-page', data, draft: true, ...asEditor() })
  const read = (draft = false, user: User | null = null) =>
    payload.findGlobal({ slug: 'home-page', draft, overrideAccess: false, user })
  const newestEntry = async () =>
    (
      await payload.find({
        collection: 'activity',
        where: { itemType: { equals: 'home-page' } },
        sort: '-id',
        limit: 1,
        depth: 0,
      })
    ).docs[0] as ActivityEntry | undefined
  const entryCount = async () =>
    (await payload.count({ collection: 'activity', where: { itemType: { equals: 'home-page' } } }))
      .totalDocs

  // Run first: nothing is saved yet
  it('shows visitors the defaults until it is first published', async () => {
    const visitor = await read()
    expect(visitor.updatedAt).toBeUndefined()
    expect(visitor.hero).toBeUndefined()
    expect(data.withHomeDefaults(visitor)).toEqual(HOME_DEFAULTS)
    // The site's own read, as the home page makes it
    expect(data.withHomeDefaults(await data.getHomePage())).toEqual(HOME_DEFAULTS)
  })

  it('turns down a button that goes nowhere, saying how to write one', async () => {
    expect(
      await errorsOf(
        publish({ hero: { heading: 'Welcome', buttons: [{ label: 'About', url: 'about' }] } }),
      ),
    ).toEqual([expect.objectContaining({ message: LINK_ERROR, path: 'hero.buttons.0.url' })])
    expect(
      await errorsOf(
        publish({ hero: { heading: 'Welcome', buttons: [{ label: 'About', url: '/ab out' }] } }),
      ),
    ).toEqual([expect.objectContaining({ message: LINK_ERROR })])
    expect(
      await errorsOf(
        publish({
          whatToExpect: {
            ...HOME_DEFAULTS.whatToExpect,
            button: { label: 'Beliefs', url: 'about#beliefs' },
          },
        }),
      ),
    ).toEqual([expect.objectContaining({ message: LINK_ERROR, path: 'whatToExpect.button.url' })])
  })

  it('needs every point of the list filled in, and at least one', async () => {
    expect(
      await errorsOf(
        publish({
          whatToExpect: {
            ...HOME_DEFAULTS.whatToExpect,
            items: [{ text: 'Singing' }, { text: '' }],
          },
        }),
      ),
    ).toEqual([expect.objectContaining({ path: 'whatToExpect.items.1.text' })])
    expect(
      await errorsOf(publish({ whatToExpect: { ...HOME_DEFAULTS.whatToExpect, items: [] } })),
    ).toEqual([expect.objectContaining({ path: 'whatToExpect.items' })])
  })

  it('publishes for everyone, refreshes the home page at once, and records it', async () => {
    await publish({
      hero: {
        heading: 'Version A',
        buttons: [
          { label: 'Plan a Visit', url: '/about#services' },
          { label: 'Watch', url: 'https://www.youtube.com/@colomabible' },
        ],
      },
    })
    expect((await read()).hero?.heading).toBe('Version A')
    // The rest is the defaults, filled in by the admin
    expect((await read()).whatToExpect?.items?.map(({ text }) => text)).toEqual(
      HOME_DEFAULTS.whatToExpect.items.map(({ text }) => text),
    )
    expect(nextCache.revalidateTag).toHaveBeenCalledWith('global_home-page', { expire: 0 })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/')
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      itemType: 'home-page',
      title: 'Home page',
      who: ED,
      audience: 'editors',
      // A first publish puts all of it on the site
      changedFields: [],
    })
  })

  it('keeps a draft to those whose roles read it, and leaves the site as it was', async () => {
    const before = await entryCount()
    await saveDraft({ hero: { heading: 'Version B' } })
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect(nextCache.revalidatePath).not.toHaveBeenCalled()

    // Visitors, even asking for drafts, see what's published
    expect((await read()).hero?.heading).toBe('Version A')
    expect((await read(true)).hero?.heading).toBe('Version A')
    expect((await data.findHomePage(payload)).hero?.heading).toBe('Version A')
    const rest = await api('/globals/home-page?draft=true')
    expect(((await rest.json()) as HomePage).hero?.heading).toBe('Version A')
    // A signed-in editor previewing sees the draft
    expect((await read(true, editor)).hero?.heading).toBe('Version B')
    expect((await data.findHomePage(payload, editor)).hero?.heading).toBe('Version B')

    expect(await entryCount()).toBe(before + 1)
    expect(await newestEntry()).toMatchObject({
      action: 'savedDraft',
      changedFields: ['hero'],
    })
  })

  it("doesn't record the live preview's autosaves, and a publish lists what changed on the site", async () => {
    const before = await entryCount()
    const autosave = await api(
      '/globals/home-page?draft=true&autosave=true',
      {
        method: 'POST',
        body: JSON.stringify({ community: { ...HOME_DEFAULTS.community, heading: 'Typing…' } }),
      },
      true,
    )
    expect(autosave.status).toBe(200)
    expect(await entryCount()).toBe(before)
    expect(nextCache.revalidateTag).not.toHaveBeenCalled()
    expect((await read(true, editor)).community?.heading).toBe('Typing…')
    expect((await read()).community?.heading).toBe(HOME_DEFAULTS.community.heading)

    // Publishing the draft as it stands: compared with what the site showed, not the last draft
    const draft = await read(true, editor)
    await payload.updateGlobal({
      slug: 'home-page',
      data: { ...draft, _status: 'published' },
      draft: true,
      ...asEditor(),
    })
    expect(await newestEntry()).toMatchObject({
      action: 'published',
      changedFields: ['hero', 'community'],
    })
    expect((await read()).hero?.heading).toBe('Version B')
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/')
  })

  it('can be changed only by those with the Pages role', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'home-page',
        data: { hero: { heading: 'Vandalized' } },
        overrideAccess: false,
      }),
    ).rejects.toThrow()
    const rest = await api('/globals/home-page', {
      method: 'POST',
      body: JSON.stringify({ hero: { heading: 'Vandalized' } }),
    })
    expect(rest.status).toBe(403)
  })

  it('keeps what an editor emptied on purpose', async () => {
    await publish({ hero: { heading: 'No buttons', buttons: [] } })
    const home = data.withHomeDefaults(await data.getHomePage())
    expect(home.hero.heading).toBe('No buttons')
    expect(home.hero.buttons ?? []).toEqual([])
  })

  it('can be unpublished, which puts the defaults back on the site', async () => {
    // The admin's menu has no Unpublish for the page, but the API still takes one
    const unpublish = await api(
      '/globals/home-page',
      { method: 'POST', body: JSON.stringify({ _status: 'draft' }) },
      true,
    )
    expect(unpublish.status).toBe(200)
    expect(await newestEntry()).toMatchObject({ action: 'unpublished', title: 'Home page' })
    expect(nextCache.revalidatePath).toHaveBeenCalledWith('/')
    expect((await read()).updatedAt).toBeUndefined()
    expect(data.withHomeDefaults(await data.getHomePage())).toEqual(HOME_DEFAULTS)
    // Editors still see what was there
    expect((await read(true, editor)).hero?.heading).toBe('No buttons')
  })

  it('makes the sections’ content, with chosen photos and the built-in ones', async () => {
    // A photo straight into the database, where an upload leaves it
    const now = new Date().toISOString()
    const photo = (await payload.db.create({
      collection: 'media',
      data: {
        alt: '  The church at sunset ',
        filename: 'church.jpg',
        mimeType: 'image/jpeg',
        width: 2400,
        height: 1100,
        focalX: 40,
        focalY: 60,
        createdAt: now,
        updatedAt: now,
      },
    })) as Media
    const pdf = (await payload.db.create({
      collection: 'media',
      data: { filename: 'notes.pdf', mimeType: 'application/pdf', createdAt: now, updatedAt: now },
    })) as Media
    // Only images can be chosen
    expect(
      await errorsOf(publish({ community: { ...HOME_DEFAULTS.community, photos: [pdf.id] } })),
    ).toEqual([expect.objectContaining({ path: 'community.photos' })])
    expect(mediaPhoto({ ...pdf, url: '/media/notes.pdf' })).toBeUndefined()
    await publish({
      hero: { heading: 'Welcome', photo: photo.id, buttons: HOME_DEFAULTS.hero.buttons },
      community: { ...HOME_DEFAULTS.community, photos: [photo.id] },
    })
    // No service times while the website has never read the church's calendar…
    expect((await data.getHomeContent({ photos: BUILT_IN })).serviceTimes).toEqual([])
    // …and the About page's, once it has: here from the copy the calendar refresh saves, as when
    // Google can't be read (src/google/weeklyServices.ts)
    await payload.kv.set(WEEKLY_SERVICES_KEY, {
      savedAt: new Date().toISOString(),
      services: [
        service('Bible Study and Prayer Meeting', 3, '18:30'),
        service('Lord’s Day Worship', 0, '11:00'),
        service('Sunday School', 0, '09:45'),
        // On the calendar, but no row on the About page
        service('Youth Group', 5, '19:00'),
      ],
    })

    const content = await data.getHomeContent({ photos: BUILT_IN })
    await payload.kv.delete(WEEKLY_SERVICES_KEY)
    expect(content.hero).toMatchObject({
      heading: 'Welcome',
      photo: { alt: 'The church at sunset', position: '40% 60%' },
      buttons: [
        { label: 'Plan a Visit', href: '/about#services' },
        { label: 'Learn More', href: '/about' },
      ],
    })
    expect(content.hero.photo.media?.id).toBe(photo.id)
    // The About page's rows (its defaults here, as it was never published), in their order, as the
    // calendar has them now: Morning Worship renamed there, and Evening Worship no longer on it
    expect(content.serviceTimes).toEqual([
      { title: 'Sunday School', when: 'Sun\u00a09:45\u00a0am' },
      { title: 'Lord’s Day Worship', when: 'Sun\u00a011:00\u00a0am' },
      { title: 'Bible Study and Prayer Meeting', when: 'Wed\u00a06:30\u00a0pm' },
    ])
    // From the About page's Why we exist (its default here, as it was never published)
    expect(content.mission).toBe(ABOUT_DEFAULTS.why.text)
    expect(content.whatToExpect).toEqual({
      heading: 'What to Expect',
      intro: HOME_DEFAULTS.whatToExpect.intro,
      items: HOME_DEFAULTS.whatToExpect.items.map(({ text }) => text),
      button: { label: 'What We Believe', href: '/about#beliefs' },
      photo: BUILT_IN.whatToExpect,
    })
    expect(content.community.photos.map((p) => p.media?.id)).toEqual([photo.id])
    expect(content.panels).toEqual({
      bulletin: { heading: 'This Week’s Bulletin', bulletin: null },
      sermon: { heading: 'Most Recent Sermon', sermon: null },
      hymns: { heading: 'New Hymns', hymns: [] },
    })
  })

  it("shows the About page's published Why we exist, also in the home page's preview", async () => {
    // Straight to the database: only Why we exist matters here
    await payload.db.updateGlobal({
      slug: 'about-page',
      data: { why: { text: 'One place for the mission.' }, _status: 'published' },
    })
    expect((await data.getHomeContent({ photos: BUILT_IN })).mission).toBe(
      'One place for the mission.',
    )
    // A signed-in editor previewing Home still sees the published About words
    expect((await data.getHomeContent({ photos: BUILT_IN, previewUser: editor })).mission).toBe(
      'One place for the mission.',
    )
  })

  it('uses the built-in photos where none is chosen', () => {
    const content = data.toHomeContent({
      home: HOME_DEFAULTS,
      services: null,
      bulletin: null,
      sermon: null,
      hymns: null,
      photos: BUILT_IN,
    })
    expect(content.hero.photo).toBe(BUILT_IN.hero)
    expect(content.whatToExpect.photo).toBe(BUILT_IN.whatToExpect)
    expect(content.community.photos).toBe(BUILT_IN.community)
    expect(content.serviceTimes).toEqual([])
  })

  it('makes the panels from the newest bulletin, sermon and hymns', () => {
    expect(
      data.toHomeBulletin({
        id: 1,
        sunday: '2026-12-13',
        title: 'Sunday, December 13, 2026',
        url: '/bulletins/2026-12-13.pdf',
        filesize: 120_000,
      }),
    ).toEqual({
      title: 'Sunday, December 13, 2026',
      sunday: '2026-12-13',
      href: '/bulletins/2026-12-13.pdf',
      filesize: 120_000,
      preview: null,
    })
    // Nothing to link to
    expect(
      data.toHomeBulletin({ id: 1, sunday: '2026-12-13', title: '', url: '', filesize: null }),
    ).toBeNull()

    // The sermon as the sermon lists have it, for the card the Sermons page draws it with
    // (SermonCard, tests/int/homeSections.int.spec.ts)
    const sermon = {
      id: 1,
      title: 'Born Again',
      slug: '2026-12-06-born-again',
      date: '2026-12-07T03:30:00.000Z',
      speaker: { id: 1, name: 'Andrew Adams', slug: 'andrew-adams' } as never,
      audio: { id: 1, publicId: 'abc123', filename: 'sermon.m4a', duration: 1500 } as never,
    }
    const content = (latest: typeof sermon | null) =>
      data.toHomeContent({
        home: HOME_DEFAULTS,
        services: null,
        bulletin: null,
        sermon: latest,
        hymns: null,
        photos: BUILT_IN,
      }).panels.sermon
    expect(content(sermon)).toEqual({ heading: 'Most Recent Sermon', sermon })
    expect(content(null)).toEqual({ heading: 'Most Recent Sermon', sermon: null })

    expect(
      data.toHomeHymns([
        { id: 1, title: 'Be Thou My Vision', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
        { id: 2, title: 'In Christ Alone', youtubeUrl: null },
        { id: 3, title: 'Not a Video', youtubeUrl: 'https://example.com/x' },
      ]),
    ).toEqual([
      { title: 'Be Thou My Vision', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
      { title: 'In Christ Alone' },
      { title: 'Not a Video' },
    ])
  })

  // The sermon's are SermonCard's (tests/int/homeSections.int.spec.ts)
  it('shows titles with curly apostrophes and quotes, as everywhere on the site', () => {
    expect(
      data.toHomeHymns([
        { id: 1, title: "'Tis So Sweet to Trust in Jesus", youtubeUrl: null },
        { id: 2, title: "It's Well", youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
      ]),
    ).toEqual([
      { title: '’Tis So Sweet to Trust in Jesus' },
      { title: 'It’s Well', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
    ])
  })

  // The mission and What to expect's intro get theirs from Paragraphs, where they're drawn
  it('gives its headings, short words, service names and buttons curly quotes too', () => {
    const content = data.toHomeContent({
      home: {
        hero: {
          heading: "God's House",
          buttons: [{ label: "Plan a Visit '26", url: '/about#services' }],
        },
        whatToExpect: {
          heading: "What You'll Find",
          intro: "You'll hear:",
          items: [{ text: 'Singing "Amazing Grace"' }],
          button: { label: "What We've Believed", url: '/about#beliefs' },
        },
        community: { heading: "Who We're With", text: "Y'all come!" },
        panels: {
          bulletinHeading: "This Week's Bulletin",
          sermonHeading: "Last Sunday's Sermon",
          hymnsHeading: "Hymns We're Learning",
        },
      },
      services: [service("Kids' Church", 0, '11:00')],
      bulletin: null,
      sermon: null,
      hymns: null,
      photos: BUILT_IN,
      mission: "We're a church.",
    })
    expect(content.hero.heading).toBe('God’s House')
    expect(content.hero.buttons).toEqual([{ label: 'Plan a Visit ’26', href: '/about#services' }])
    expect(content.serviceTimes).toEqual([
      { title: 'Kids’ Church', when: 'Sun\u00a011:00\u00a0am' },
    ])
    expect(content.mission).toBe("We're a church.")
    expect(content.whatToExpect).toMatchObject({
      heading: 'What You’ll Find',
      intro: "You'll hear:",
      items: ['Singing “Amazing Grace”'],
      button: { label: 'What We’ve Believed', href: '/about#beliefs' },
    })
    expect(content.community).toMatchObject({ heading: 'Who We’re With', text: 'Y’all come!' })
    expect(
      [content.panels.bulletin, content.panels.sermon, content.panels.hymns].map((p) => p.heading),
    ).toEqual(['This Week’s Bulletin', 'Last Sunday’s Sermon', 'Hymns We’re Learning'])
  })
})
