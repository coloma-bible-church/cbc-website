// @vitest-environment node
import {
  createLocalReq,
  handleEndpoints,
  type Access,
  type Payload,
  type PayloadRequest,
  type TypedUser,
} from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { currentRoles, OLD_ROLES, ROLE_OPTIONS } from '@/access/roles'
import { DashboardShortcuts } from '@/components/DashboardShortcuts'
import { NoAccess } from '@/components/NoAccess'
import {
  EDITOR_BECAME,
  giveEditorsTheirRoles,
} from '@/migrations/20261219_033138_editors_keep_their_access'
import type { User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Each new account and sign-in hashes a password the slow way, a dozen or so a test, while other
// test files run beside it
vi.setConfig({ testTimeout: 60_000 })

const password = 'test-password-1'
// Payload's Forbidden, or NotFound when access is a query that excludes the document
const DENIED = /not allowed|not found/i
const quiet = { context: { disableRevalidate: true } }

// One account for each role, one with two, and one with none
type Who = 'admin' | 'pages' | 'sermons' | 'office' | 'reviewer' | 'pagesAndOffice' | 'none'
const ROLES_OF: Record<Who, User['roles']> = {
  admin: ['admin'],
  pages: ['pages'],
  sermons: ['sermons'],
  office: ['office'],
  reviewer: ['reviewer'],
  pagesAndOffice: ['pages', 'office'],
  none: [],
}

let payload: Payload
let stop: () => Promise<void>
const users = {} as Record<Who, User>
const tokens = {} as Record<Who, string>

// Its own database, so the first-user rule sees an empty users collection
beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('roles'))
})

afterAll(async () => {
  await stop?.()
})

const asUser = (user: User | null) => ({ user, overrideAccess: false }) as const

/** Payload's REST API, as the admin calls it; null is someone not signed in */
const api = (path: string, init: RequestInit = {}, as: Who | null = null) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(as ? { Authorization: `JWT ${tokens[as]}` } : {}),
      },
    }),
  })

describe('user roles', () => {
  it('makes the first account an admin, and gives later ones only the roles picked', async () => {
    for (const who of Object.keys(ROLES_OF) as Who[]) {
      const email = `${who}@example.test`
      // Picked by an admin, except the first account's, which nobody picks
      const roles = who === 'admin' ? undefined : ROLES_OF[who]
      users[who] = await payload.create({
        collection: 'users',
        data: { email, name: `${who} account`, password, ...(roles ? { roles } : {}) },
      })
      tokens[who] = (await payload.login({ collection: 'users', data: { email, password } })).token!
    }
    for (const who of Object.keys(ROLES_OF) as Who[]) {
      expect(users[who].roles, who).toEqual(ROLES_OF[who])
    }
    const unpicked = await payload.create({
      collection: 'users',
      data: { email: 'unpicked@example.test', name: 'Una Picked', password },
    })
    expect(unpicked.roles ?? []).toEqual([])
    await payload.delete({ collection: 'users', id: unpicked.id })
  })

  it('only lets admins create accounts and change roles', async () => {
    await expect(
      payload.create({
        collection: 'users',
        data: { email: 'x@example.test', name: 'Xavier', password },
        ...asUser(users.pages),
      }),
    ).rejects.toThrow(DENIED)

    const self = await payload.update({
      collection: 'users',
      id: users.pages.id,
      data: { name: 'Pat Pages', roles: ['admin'] },
      ...asUser(users.pages),
    })
    expect(self.name).toBe('Pat Pages')
    expect(self.roles).toEqual(['pages'])

    await expect(
      payload.update({
        collection: 'users',
        id: users.admin.id,
        data: { name: 'Hacked' },
        ...asUser(users.pages),
      }),
    ).rejects.toThrow(DENIED)
    await expect(
      payload.delete({ collection: 'users', id: users.admin.id, ...asUser(users.pages) }),
    ).rejects.toThrow(DENIED)

    const given = await payload.update({
      collection: 'users',
      id: users.office.id,
      data: { roles: ['office', 'reviewer'] },
      ...asUser(users.admin),
    })
    expect(given.roles).toEqual(['office', 'reviewer'])
    await payload.update({ collection: 'users', id: users.office.id, data: { roles: ['office'] } })
  })

  it('never leaves the site without an admin', async () => {
    const second = await payload.create({
      collection: 'users',
      data: { email: 'second@example.test', name: 'Second', password, roles: ['pages'] },
    })
    await expect(
      payload.update({
        collection: 'users',
        id: users.admin.id,
        data: { roles: ['pages'] },
        ...asUser(users.admin),
      }),
    ).rejects.toThrow('at least one admin')
    await expect(
      payload.delete({ collection: 'users', id: users.admin.id, ...asUser(users.admin) }),
    ).rejects.toThrow('at least one admin')

    // With a second admin, the first can step down, and back up again
    await payload.update({
      collection: 'users',
      id: second.id,
      data: { roles: ['admin'] },
      ...asUser(users.admin),
    })
    const steppedDown = await payload.update({
      collection: 'users',
      id: users.admin.id,
      data: { roles: ['pages'] },
      ...asUser(users.admin),
    })
    expect(steppedDown.roles).toEqual(['pages'])
    await payload.update({ collection: 'users', id: users.admin.id, data: { roles: ['admin'] } })
    await payload.delete({ collection: 'users', id: second.id })
  })

  it('keeps an admin when several are removed in one request', async () => {
    const more = await Promise.all(
      ['b@example.test', 'c@example.test'].map((email) =>
        payload.create({
          collection: 'users',
          data: { email, name: 'Another Admin', password, roles: ['admin'] },
        }),
      ),
    )
    const adminIds = [users.admin.id, ...more.map((user) => user.id)]
    const admins = { roles: { in: ['admin'] } }

    const demoted = await payload.update({
      collection: 'users',
      where: { id: { in: adminIds } },
      data: { roles: ['sermons'] },
      ...asUser(users.admin),
    })
    expect(demoted.errors).toHaveLength(1)
    expect((await payload.count({ collection: 'users', where: admins })).totalDocs).toBe(1)

    const lastAdmin = (await payload.find({ collection: 'users', where: admins })).docs[0]
    await payload.update({
      collection: 'users',
      where: { id: { in: adminIds } },
      data: { roles: ['admin'] },
    })
    const deleted = await payload.delete({
      collection: 'users',
      where: { id: { in: more.map((user) => user.id) } },
      ...asUser(lastAdmin),
    })
    expect(deleted.errors).toHaveLength(0)
    expect((await payload.count({ collection: 'users', where: admins })).totalDocs).toBe(1)
    users.admin = (await payload.find({ collection: 'users', where: admins })).docs[0]
  })
})

// What each role may do with each collection and global, as docs/OPERATIONS.md ("Accounts and
// roles") says: e, add, change, delete and publish; a, add only; r, read in the admin, drafts and
// earlier versions included. Admins may do everything. Anyone else may only do what visitors may.
const PAGE_GLOBALS = ['home-page', 'about-page', 'sermons-page', 'resources-page', 'contact-page']
const PAGES = [
  ...PAGE_GLOBALS,
  'pages',
  'media',
  'payload-folders',
  'header',
  'footer',
  'site-settings',
]
const SERMONS = ['sermons', 'sermon-audio', 'speakers', 'series']
const OFFICE = ['bulletins', 'hymns', 'messages', 'groupme-posts']
const MAY: Record<Exclude<Who, 'admin'>, { e?: string[]; a?: string[]; r?: string[] }> = {
  pages: { e: PAGES },
  sermons: { e: SERMONS, a: ['media'], r: ['old-site-records', 'payload-folders'] },
  office: { e: OFFICE },
  reviewer: { r: [...PAGES, ...SERMONS, 'bulletins', 'hymns'] },
  pagesAndOffice: { e: [...PAGES, ...OFFICE] },
  none: {},
}
// What anyone reads through the REST API, signed in or not
const VISITORS_READ: Record<string, Answer> = {
  ...Object.fromEntries([...PAGE_GLOBALS, 'pages', 'sermons'].map((slug) => [slug, 'published'])),
  ...Object.fromEntries(
    ['media', 'speakers', 'series', 'bulletins', 'hymns', 'header', 'footer', 'site-settings'].map(
      (slug) => [slug, 'all'],
    ),
  ),
}
// What only the site adds, or nobody changes, admins included
const NOBODY_ADDS = ['messages', 'groupme-posts', 'old-site-records', 'voiceprints']
const NOBODY_CHANGES = ['groupme-posts', 'old-site-records', 'voiceprints']
const NOBODY_READS = ['voiceprints']
// With rules of their own, checked below: accounts, the activity log and who has an item open
const OWN_RULES = ['users', 'activity', 'payload-locked-documents']
// Payload's own, which look after themselves: nobody but Payload reads its jobs and stored values,
// each person reads and keeps their own preferences, and the migrations have no API
const INTERNAL = ['payload-jobs', 'payload-kv', 'payload-preferences', 'payload-migrations']

type Answer = 'all' | 'published' | 'none' | string
type Operation = 'create' | 'read' | 'update' | 'delete' | 'readVersions'

/** What `who` should get for `operation` on `slug` */
function expected(who: Who, slug: string, operation: Operation): Answer {
  if (operation === 'read' && NOBODY_READS.includes(slug)) return 'none'
  if (operation === 'create' && NOBODY_ADDS.includes(slug)) return 'none'
  if (['update', 'delete'].includes(operation) && NOBODY_CHANGES.includes(slug)) return 'none'
  if (who === 'admin') return 'all'
  const { e = [], a = [], r = [] } = MAY[who]
  const edits = e.includes(slug)
  const reads = edits || r.includes(slug)
  switch (operation) {
    case 'create':
      return edits || a.includes(slug) ? 'all' : 'none'
    case 'update':
    case 'delete':
      return edits ? 'all' : 'none'
    case 'read':
      return reads ? 'all' : (VISITORS_READ[slug] ?? 'none')
    case 'readVersions':
      return reads ? 'all' : 'none'
  }
}

/** A REST request by `who`, as the admin or another site would send it */
async function restRequest(who: Who | null): Promise<PayloadRequest> {
  const user = who ? ({ ...users[who], collection: 'users' } as TypedUser) : undefined
  const req = await createLocalReq({ user }, payload)
  req.payloadAPI = 'REST'
  return req
}

/** What an access rule answers: everything, nothing, only what's published, or a query */
async function ask(access: Access | undefined, req: PayloadRequest): Promise<Answer> {
  if (!access) return 'no rule'
  const result = await access({ req })
  if (result === true) return 'all'
  if (result === false) return 'none'
  if (JSON.stringify(result) === JSON.stringify({ _status: { equals: 'published' } })) {
    return 'published'
  }
  return JSON.stringify(result)
}

const everyone = Object.keys(ROLES_OF) as Who[]

describe('what each role may do', () => {
  it('gives every collection and global the access its roles say, and no more', async () => {
    const wrong: string[] = []
    for (const who of [...everyone, null]) {
      const req = await restRequest(who)
      const check = async (slug: string, operation: Operation, access: Access | undefined) => {
        const want = who ? expected(who, slug, operation) : expected('none', slug, operation)
        const got = await ask(access, req)
        if (got !== want)
          wrong.push(`${who ?? 'visitor'} ${operation} ${slug}: ${got}, not ${want}`)
      }
      for (const { slug, access, versions } of payload.config.collections) {
        if ([...OWN_RULES, ...INTERNAL].includes(slug)) continue
        for (const operation of ['create', 'read', 'update', 'delete'] as const) {
          await check(slug, operation, access[operation])
        }
        if (versions) await check(slug, 'readVersions', access.readVersions)
      }
      for (const { slug, access, versions } of payload.config.globals) {
        await check(slug, 'read', access.read)
        await check(slug, 'update', access.update)
        if (versions) await check(slug, 'readVersions', access.readVersions)
      }
    }
    expect(wrong).toEqual([])
  })

  it('lets everyone read their own account, anyone with a role the others, and only admins change them', async () => {
    const own = (who: Who) => JSON.stringify({ id: { equals: users[who].id } })
    const { access } = payload.collections.users.config
    for (const who of everyone) {
      const req = await restRequest(who)
      const admin = who === 'admin'
      expect(
        {
          create: await ask(access.create, req),
          read: await ask(access.read, req),
          update: await ask(access.update, req),
          delete: await ask(access.delete, req),
          unlock: await ask(access.unlock, req),
          admin: await access.admin!({ req }),
        },
        who,
      ).toEqual({
        create: admin ? 'all' : 'none',
        read: who === 'none' ? own(who) : 'all',
        update: admin ? 'all' : own(who),
        delete: admin ? 'all' : 'none',
        unlock: admin ? 'all' : 'none',
        // Everyone signed in opens the admin, to change their own name and password
        admin: true,
      })
    }
    const visitor = await restRequest(null)
    expect(await ask(access.read, visitor)).toBe('none')
    expect(await access.admin!({ req: visitor })).toBe(false)
  })

  it('shows each person the activity log’s entries about what they read, and admins all of them', async () => {
    const { access } = payload.collections.activity.config
    // What the log records (src/activity/plugin.ts)
    const LOGGED = [...PAGES, ...SERMONS, ...OFFICE, 'users']
    for (const who of everyone) {
      const req = await restRequest(who)
      const answer = await ask(access.read, req)
      if (who === 'admin') expect(answer).toBe('all')
      else if (who === 'none') expect(answer).toBe('none')
      else {
        const { e = [], r = [] } = MAY[who]
        const [audience, kinds] = (
          JSON.parse(answer) as { and: [unknown, { itemType: { in: string[] } }] }
        ).and
        // Never the entries for admins only: accounts, sign-ins and messages
        expect(audience, who).toEqual({ audience: { equals: 'editors' } })
        // Every kind of item the log records that the role edits or reads, and nothing else
        expect([...kinds.itemType.in].sort(), who).toEqual(
          [...new Set([...e, ...r])].filter((slug) => LOGGED.includes(slug)).sort(),
        )
      }
      for (const operation of ['create', 'update', 'delete'] as const) {
        expect(await ask(access[operation], req)).toBe('none')
      }
    }
  })

  it('shows each person in the admin only what their roles let them change or read', async () => {
    const shown = (who: Who) => {
      const user = users[who]
      const visible = (entity: { admin: { hidden?: unknown } }) =>
        typeof entity.admin.hidden === 'function'
          ? !entity.admin.hidden({ user })
          : !entity.admin.hidden
      return [
        ...payload.config.collections.filter(visible).map(({ slug }) => slug),
        ...payload.config.globals.filter(visible).map(({ slug }) => slug),
      ].sort()
    }
    // Not the Footer: hidden from everyone, its links are the Header's
    const ALL_GLOBALS = [...PAGE_GLOBALS, 'header', 'site-settings']
    const PAGES_SHOWN = ['pages', 'media', 'activity', ...ALL_GLOBALS]
    const OFFICE_SHOWN = ['bulletins', 'hymns', 'messages', 'groupme-posts', 'activity']
    const sorted = (slugs: string[]) => [...new Set(slugs)].sort()
    expect(shown('admin')).toEqual(
      sorted([...PAGES_SHOWN, ...SERMONS, ...OFFICE_SHOWN, 'users', 'old-site-records']),
    )
    expect(shown('pages')).toEqual(sorted(PAGES_SHOWN))
    expect(shown('sermons')).toEqual(sorted([...SERMONS, 'old-site-records', 'activity']))
    expect(shown('office')).toEqual(sorted(OFFICE_SHOWN))
    expect(shown('reviewer')).toEqual(sorted([...PAGES_SHOWN, ...SERMONS, 'bulletins', 'hymns']))
    expect(shown('pagesAndOffice')).toEqual(sorted([...PAGES_SHOWN, ...OFFICE_SHOWN]))
    expect(shown('none')).toEqual([])
  })

  it('lets each role do what it may, and stops it doing anything else', async () => {
    // Pages: pages, the fixed pages, the header, footer and settings
    const page = await payload.create({
      collection: 'pages',
      data: { title: 'Missions', slug: 'missions', layout: [] },
      draft: true,
      ...quiet,
      ...asUser(users.pages),
    })
    await payload.updateGlobal({
      slug: 'footer',
      data: { navItems: [] },
      ...quiet,
      ...asUser(users.pages),
    })
    await expect(
      payload.create({
        collection: 'sermons',
        // Turned away before the rest of a sermon would be needed
        data: { title: 'Grace' } as never,
        ...quiet,
        ...asUser(users.pages),
      }),
    ).rejects.toThrow(DENIED)
    await expect(
      payload.create({
        collection: 'hymns',
        data: { title: 'Abide with Me', introduced: '2026-12-06T12:00:00.000Z' },
        ...quiet,
        ...asUser(users.pages),
      }),
    ).rejects.toThrow(DENIED)

    // Sermons: sermons, speakers and series, and the old site's records to look back at
    await payload.create({
      collection: 'speakers',
      data: { name: 'Paul Preacher', slug: 'paul-preacher' },
      ...quiet,
      ...asUser(users.sermons),
    })
    await payload.find({ collection: 'old-site-records', ...asUser(users.sermons) })
    await expect(
      payload.delete({ collection: 'pages', id: page.id, ...quiet, ...asUser(users.sermons) }),
    ).rejects.toThrow(DENIED)
    await expect(
      payload.updateGlobal({
        slug: 'header',
        data: { navItems: [] },
        ...quiet,
        ...asUser(users.sermons),
      }),
    ).rejects.toThrow(DENIED)

    // Office: hymns, bulletins, messages and GroupMe posts
    const hymn = await payload.create({
      collection: 'hymns',
      data: { title: 'Be Thou My Vision', introduced: '2026-12-06T12:00:00.000Z' },
      ...quiet,
      ...asUser(users.office),
    })
    await payload.find({ collection: 'messages', ...asUser(users.office) })
    await payload.find({ collection: 'groupme-posts', ...asUser(users.office) })
    await expect(
      payload.updateGlobal({
        slug: 'site-settings',
        data: { phone: '(269) 555-0100' },
        ...quiet,
        ...asUser(users.office),
      }),
    ).rejects.toThrow(DENIED)

    // Reviewer: reads drafts and earlier versions, changes nothing
    const drafts = await payload.find({
      collection: 'pages',
      draft: true,
      ...asUser(users.reviewer),
    })
    expect(drafts.docs.map(({ title }) => title)).toEqual(['Missions'])
    await payload.findVersions({ collection: 'pages', ...asUser(users.reviewer) })
    await payload.findGlobal({ slug: 'home-page', draft: true, ...asUser(users.reviewer) })
    for (const attempt of [
      () =>
        payload.update({
          collection: 'hymns',
          id: hymn.id,
          data: { title: 'x' },
          ...quiet,
          ...asUser(users.reviewer),
        }),
      () =>
        payload.update({
          collection: 'pages',
          id: page.id,
          data: { title: 'x' },
          draft: true,
          ...quiet,
          ...asUser(users.reviewer),
        }),
      () =>
        payload.updateGlobal({
          slug: 'home-page',
          data: {},
          draft: true,
          ...quiet,
          ...asUser(users.reviewer),
        }),
      () => payload.find({ collection: 'messages', ...asUser(users.reviewer) }),
      () => payload.find({ collection: 'groupme-posts', ...asUser(users.reviewer) }),
    ]) {
      await expect(attempt()).rejects.toThrow(DENIED)
    }

    // Two roles: what each allows
    await payload.update({
      collection: 'hymns',
      id: hymn.id,
      data: { title: 'Be Thou My Vision (new tune)' },
      ...quiet,
      ...asUser(users.pagesAndOffice),
    })
    await payload.update({
      collection: 'pages',
      id: page.id,
      data: { title: 'Missions and Outreach' },
      draft: true,
      ...quiet,
      ...asUser(users.pagesAndOffice),
    })
  })

  it('keeps where Contact page messages go to admins, in Site settings that Pages edits', async () => {
    const recipient = 'office@example.test'
    await payload.updateGlobal({
      slug: 'site-settings',
      data: { contactFormRecipient: recipient },
      ...quiet,
    })
    const read = await payload.findGlobal({ slug: 'site-settings', ...asUser(users.pages) })
    expect(read).not.toHaveProperty('contactFormRecipient')
    await payload.updateGlobal({
      slug: 'site-settings',
      data: { phone: '(269) 555-0101', contactFormRecipient: 'someone@example.test' },
      ...quiet,
      ...asUser(users.pages),
    })
    const saved = await payload.findGlobal({ slug: 'site-settings', ...asUser(users.admin) })
    expect(saved).toMatchObject({ phone: '(269) 555-0101', contactFormRecipient: recipient })
  })

  it('lets the site’s own endpoints in only for the roles they serve', async () => {
    const post = (as: Who) =>
      api('/groupme-posts/post', { method: 'POST', body: '{"text":"Hello"}' }, as)
    expect((await post('pages')).status).toBe(403)
    expect((await post('reviewer')).status).toBe(403)
    // Let in, then told there's no bot to post as in the tests
    expect((await post('office')).status).toBe(503)

    const confirm = (as: Who) => api('/sermons/voice-confirm', { method: 'POST', body: '{}' }, as)
    expect((await confirm('office')).status).toBe(403)
    expect((await confirm('reviewer')).status).toBe(403)
    expect((await confirm('sermons')).status).toBe(400)

    const duplicates = (as: Who) =>
      api('/sermons/possible-duplicates', { method: 'POST', body: '{"title":"Grace"}' }, as)
    expect((await duplicates('office')).status).toBe(403)
    expect((await duplicates('none')).status).toBe(403)
    expect((await duplicates('reviewer')).status).toBe(200)
    expect((await api('/sermons/voice-check', {}, 'pages')).status).toBe(403)

    expect((await api('/google-status', {}, 'pages')).status).toBe(403)
    expect((await api('/google-status', {}, 'office')).status).toBe(200)

    // Running the scheduled jobs: admins, and the Logic App with the cron secret
    const run = payload.config.jobs.access!.run!
    for (const who of everyone) {
      expect(await run({ req: await restRequest(who) }), who).toBe(who === 'admin')
    }
    const cron = await restRequest(null)
    cron.headers = new Headers({ Authorization: `Bearer ${process.env.CRON_SECRET}` })
    expect(await run({ req: cron })).toBe(Boolean(process.env.CRON_SECRET))
  })

  it('puts on the dashboard only the tasks a person’s roles allow', () => {
    const html = (who: Who) => {
      const element = DashboardShortcuts({ payload, user: users[who] as TypedUser })
      return element ? renderToStaticMarkup(element) : ''
    }
    expect(html('office')).toContain('Check or fix a bulletin')
    expect(html('office')).toContain('Add a hymn')
    expect(html('office')).toContain(
      '<a href="/admin/collections/groupme-posts">Post an announcement to GroupMe</a>',
    )
    expect(html('office')).not.toContain('Add a sermon')
    expect(html('office')).not.toContain('Change the Home page')
    expect(html('office')).not.toContain('Add a photo or PDF')
    expect(html('sermons')).toContain('Add a sermon')
    expect(html('sermons')).not.toContain('Check or fix a bulletin')
    expect(html('sermons')).not.toContain('GroupMe')
    // Sermons add a photo only from a speaker's or series' form
    expect(html('sermons')).not.toContain('Add a photo or PDF')
    // Named as the admin's menu names them
    expect(html('pages')).toContain(
      '<a href="/admin/globals/header">Change the links at the top and bottom of the website in Menu links</a>',
    )
    expect(html('pages')).toContain(
      '<a href="/admin/collections/media/create">Add a photo or PDF to Media</a>',
    )
    expect(html('pages')).toContain(
      'Change the service times, address, phone number or email in Site settings',
    )
    expect(html('pages')).toContain('<a href="/admin/globals/home-page">Change the Home page</a>')
    expect(html('pages')).toContain(
      '<a href="/admin/collections/pages">Add or change another page in Pages, such as Missions</a>',
    )
    expect(html('pages')).not.toContain('GroupMe')
    expect(html('reviewer')).toContain('You can read everything in the menu, drafts included')
    // Sermons have Preview, not Live Preview
    expect(html('reviewer')).toContain('choose Live Preview, or Preview for a sermon.')
    expect(html('reviewer')).not.toContain('Change the')
    expect(html('admin')).not.toContain('You can read everything')
    expect(html('none')).toBe('')
  })
})

describe('an account with no role', () => {
  it('can sign in and look after itself, and nothing else', async () => {
    const none = users.none
    // Its own account, and nobody else's
    const accounts = await payload.find({ collection: 'users', ...asUser(none) })
    expect(accounts.docs.map(({ id }) => id)).toEqual([none.id])
    const renamed = await payload.update({
      collection: 'users',
      id: none.id,
      data: { name: 'Nora None', password: 'a-new-password-2', roles: ['admin'] },
      ...asUser(none),
    })
    expect(renamed).toMatchObject({ name: 'Nora None', roles: [] })
    const { token } = await payload.login({
      collection: 'users',
      data: { email: none.email, password: 'a-new-password-2' },
    })
    expect(token).toBeTruthy()
    // The new sign-in, for the tests below
    tokens.none = token!

    // No drafts, no log, no messages, and nothing to change
    const pages = await payload.find({ collection: 'pages', draft: true, ...asUser(none) })
    expect(pages.docs).toEqual([])
    for (const attempt of [
      () => payload.find({ collection: 'activity', ...asUser(none) }),
      () => payload.find({ collection: 'messages', ...asUser(none) }),
      () => payload.find({ collection: 'groupme-posts', ...asUser(none) }),
      () =>
        payload.updateGlobal({ slug: 'footer', data: { navItems: [] }, ...quiet, ...asUser(none) }),
      () =>
        payload.create({
          collection: 'speakers',
          data: { name: 'Nobody', slug: 'nobody' },
          ...quiet,
          ...asUser(none),
        }),
    ]) {
      await expect(attempt()).rejects.toThrow(DENIED)
    }
  })

  it('can’t add, take over or remove anyone’s lock, and sees and removes only its own', async () => {
    const LOCKS = 'payload-locked-documents'
    const { access } = payload.collections[LOCKS].config
    const own = JSON.stringify({ 'user.value': { equals: users.none.id } })
    for (const who of everyone) {
      const req = await restRequest(who)
      const role = who !== 'none'
      expect(
        {
          create: await ask(access.create, req),
          read: await ask(access.read, req),
          update: await ask(access.update, req),
          delete: await ask(access.delete, req),
        },
        who,
      ).toEqual({
        create: role ? 'all' : 'none',
        read: role ? 'all' : own,
        update: role ? 'all' : 'none',
        delete: role ? 'all' : own,
      })
    }
    const visitor = await restRequest(null)
    for (const operation of ['create', 'read', 'update', 'delete'] as const) {
      expect(await ask(access[operation], visitor), operation).toBe('none')
    }

    // As the admin makes them: someone working on the footer, and the account on its own page
    const lock = (user: User, item: object) =>
      payload.create({
        collection: LOCKS,
        data: { ...item, user: { relationTo: 'users', value: user.id } },
      })
    const others = await lock(users.pages, { globalSlug: 'footer' })
    const its = await lock(users.none, { document: { relationTo: 'users', value: users.none.id } })
    const ids = async (as: Who) =>
      ((await (await api(`/${LOCKS}`, {}, as)).json()) as { docs: { id: number }[] }).docs.map(
        ({ id }) => id,
      )
    expect(await ids('none')).toEqual([its.id])
    expect((await ids('reviewer')).sort()).toEqual([others.id, its.id].sort())

    const body = JSON.stringify({ globalSlug: 'header', user: { relationTo: 'users', value: 1 } })
    expect((await api(`/${LOCKS}`, { method: 'POST', body }, 'none')).status).toBe(403)
    expect((await api(`/${LOCKS}/${its.id}`, { method: 'PATCH', body }, 'none')).status).toBe(403)
    const removeOthers = await api(`/${LOCKS}/${others.id}`, { method: 'DELETE' }, 'none')
    expect([403, 404]).toContain(removeOthers.status)
    expect((await api(`/${LOCKS}/${its.id}`, { method: 'DELETE' }, 'none')).status).toBe(200)
    expect(await ids('reviewer')).toEqual([others.id])
    await payload.delete({ collection: LOCKS, id: others.id })
  })

  it('is told so on the dashboard, which shows it nothing else', () => {
    const html = (who: Who) => {
      const element = NoAccess({ payload, user: users[who] as TypedUser })
      return element ? renderToStaticMarkup(element) : ''
    }
    expect(html('none')).toContain(
      'Your account has no access yet. Ask an admin to give it a role.',
    )
    expect(html('none')).toContain('href="/admin/account"')
    expect(html('reviewer')).toBe('')
  })
})

describe('the old Editor role', () => {
  it('becomes Pages, Sermons and Office when an account is saved with it', async () => {
    const editor = await payload.create({
      collection: 'users',
      data: { email: 'old-editor@example.test', name: 'Ed Editor', password, roles: ['editor'] },
    })
    expect(editor.roles).toEqual(['pages', 'sermons', 'office'])
    const stored = await payload.db.findOne<User>({
      collection: 'users',
      where: { id: { equals: editor.id } },
    })
    expect(stored?.roles).toEqual(['pages', 'sermons', 'office'])
  })

  it('still counts as them on an account that has it, and is shown as them', async () => {
    const editor = (
      await payload.find({
        collection: 'users',
        where: { email: { equals: 'old-editor@example.test' } },
      })
    ).docs[0]
    // As the migration leaves an editor: Editor, then the roles it became
    await payload.db.updateOne({
      collection: 'users',
      id: editor.id,
      data: { roles: ['editor'] },
    })
    const shown = await payload.findByID({ collection: 'users', id: editor.id })
    expect(shown.roles).toEqual(['pages', 'sermons', 'office'])
    const raw = { ...editor, roles: ['editor'] } as User
    await payload.create({
      collection: 'hymns',
      data: { title: 'Holy, Holy, Holy', introduced: '2026-11-29T12:00:00.000Z' },
      ...quiet,
      ...asUser(raw),
    })
  })

  it('lets an editor the migration left with it change their own name, which drops it', async () => {
    const editor = (
      await payload.find({
        collection: 'users',
        where: { email: { equals: 'old-editor@example.test' } },
      })
    ).docs[0]
    // As the migration leaves an editor: Editor, then the roles it became
    const migrated = ['editor', 'pages', 'sermons', 'office'] as User['roles']
    await payload.db.updateOne({ collection: 'users', id: editor.id, data: { roles: migrated } })
    const saved = await payload.update({
      collection: 'users',
      id: editor.id,
      data: { name: 'Edwina Editor', roles: ['admin'] },
      ...asUser({ ...editor, roles: migrated }),
    })
    expect(saved).toMatchObject({ name: 'Edwina Editor', roles: ['pages', 'sermons', 'office'] })
    const stored = await payload.db.findOne<User>({
      collection: 'users',
      where: { id: { equals: editor.id } },
    })
    expect(stored?.roles).toEqual(['pages', 'sermons', 'office'])
  })

  it('isn’t offered in the role picker, though the database keeps it', () => {
    const field = payload.collections.users.config.fields.find(
      (f) => 'name' in f && f.name === 'roles',
    ) as { options: { value: string }[]; filterOptions: (args: never) => { value: string }[] }
    expect(field.options.map(({ value }) => value)).toEqual(ROLE_OPTIONS.map(({ value }) => value))
    expect(field.options.map(({ value }) => value)).toContain('editor')
    const offered = field.filterOptions({ options: field.options } as never)
    expect(offered.map(({ value }) => value)).toEqual([
      'admin',
      'pages',
      'sermons',
      'office',
      'reviewer',
    ])
  })
})

describe('the migration that keeps editors’ access', () => {
  it('maps the old Editor role to the roles it became, as roles.ts says', () => {
    expect([...EDITOR_BECAME]).toEqual([...OLD_ROLES.editor.became])
    expect(currentRoles(['editor'])).toEqual(['pages', 'sermons', 'office'])
    expect(currentRoles(['admin', 'editor', 'pages', 'nonsense'])).toEqual([
      'admin',
      'pages',
      'sermons',
      'office',
    ])
  })

  it('gives every editor Pages, Sermons and Office after their roles, once, and keeps Editor', async () => {
    const run = async (text: string) => {
      if (payload.db.name === 'postgres') {
        const { sql } = await import('@payloadcms/db-postgres')
        await (
          payload.db.drizzle as unknown as { execute: (q: unknown) => Promise<unknown> }
        ).execute(sql.raw(text))
      } else {
        const { sql } = await import('@payloadcms/db-sqlite')
        await (payload.db.drizzle as unknown as { run: (q: unknown) => Promise<unknown> }).run(
          sql.raw(text),
        )
      }
    }
    const roleType = payload.db.name === 'postgres' ? '"public"."enum_users_roles"' : undefined
    // As accounts were before the migration: editors, an admin who's also an editor, an editor
    // who somehow has Sermons already, and accounts with other roles or none
    const before: Record<string, string[]> = {
      'm-editor@example.test': ['editor'],
      'm-admin-editor@example.test': ['admin', 'editor'],
      'm-partly@example.test': ['editor', 'sermons'],
      'm-admin@example.test': ['admin'],
      'm-none@example.test': [],
    }
    const ids: Record<string, number> = {}
    for (const [email, roles] of Object.entries(before)) {
      const user = await payload.create({
        collection: 'users',
        data: { email, name: 'Migrated', password },
      })
      await payload.db.updateOne({ collection: 'users', id: user.id, data: { roles } })
      ids[email] = user.id
    }
    const stored = async () =>
      Object.fromEntries(
        await Promise.all(
          Object.entries(ids).map(async ([email, id]) => [
            email,
            (await payload.db.findOne<User>({ collection: 'users', where: { id: { equals: id } } }))
              ?.roles ?? [],
          ]),
        ),
      )
    const after = {
      'm-editor@example.test': ['editor', 'pages', 'sermons', 'office'],
      'm-admin-editor@example.test': ['admin', 'editor', 'pages', 'sermons', 'office'],
      'm-partly@example.test': ['editor', 'sermons', 'pages', 'office'],
      'm-admin@example.test': ['admin'],
      'm-none@example.test': [],
    }
    await run(giveEditorsTheirRoles(roleType))
    expect(await stored()).toEqual(after)
    // Running it again changes nothing
    await run(giveEditorsTheirRoles(roleType))
    expect(await stored()).toEqual(after)
    for (const id of Object.values(ids)) await payload.delete({ collection: 'users', id })
  })
})

describe('user names', () => {
  it('needs one, since the activity log and GroupMe announcements show it', async () => {
    const data = { email: 'nameless@example.test', password }
    await expect(payload.create({ collection: 'users', data } as never)).rejects.toThrow(/name/i)
    await expect(
      payload.create({ collection: 'users', data: { ...data, name: ' \n ' } }),
    ).rejects.toThrow(/name/i)
    await expect(
      payload.update({ collection: 'users', id: users.pages.id, data: { name: '   ' } }),
    ).rejects.toThrow(/name/i)
  })

  it('keeps it on one line, without spaces at either end', async () => {
    const renamed = await payload.update({
      collection: 'users',
      id: users.pages.id,
      data: { name: '  Pat \n  Pages ' },
    })
    expect(renamed.name).toBe('Pat Pages')
  })
})
