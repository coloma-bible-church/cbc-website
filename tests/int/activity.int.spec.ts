// @vitest-environment node
import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload, type TypedUser, type Where } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { changedFields } from '@/activity/changes'
import { ACTIVITY_ACTOR, SKIP_ACTIVITY } from '@/activity/context'
import { RecentActivity } from '@/activity/RecentActivity'
import type { ActivityEntry, Sermon, User } from '@/payload-types'
import { IMPORT_CONTEXT } from '@/sermons/importMapping'
import { startTestPayload } from '../helpers/testPayload'

// Uploads stored by Payload itself, in a folder of the test's own: none may reach Azure
vi.hoisted(() => {
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
  delete process.env.AZURE_STORAGE_ACCOUNT_BASEURL
  delete process.env.AZURE_STORAGE_CONTAINER_NAME
})

// Saving through the REST API asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>
let admin: User
let editor: User
const password = 'activity-test-password'
const tokens: Record<'admin' | 'editor', string> = { admin: '', editor: '' }
// Outside Next.js there are no pages to refresh. A new one each time: Payload notes things in it,
// such as that a version is being restored, which would carry over to the next call.
const quiet = () => ({ disableRevalidate: true })
// As the log names them: by name and email
const ED = 'Ed Editor (editor@example.test)'
const ADA = 'Ada Admin (admin@example.test)'

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('activity'))
  // The first account is an admin, later ones editors
  admin = await payload.create({
    collection: 'users',
    data: { email: 'admin@example.test', password, name: 'Ada Admin' },
  })
  editor = await payload.create({
    collection: 'users',
    data: { email: 'editor@example.test', password, name: 'Ed Editor' },
  })
  for (const [who, email] of [
    ['admin', 'admin@example.test'],
    ['editor', 'editor@example.test'],
  ] as const) {
    tokens[who] = (await payload.login({ collection: 'users', data: { email, password } })).token!
  }
})

afterAll(async () => {
  await stop?.()
})

// Payload's REST API, as the admin and the site's forms call it; null is someone not signed in
type Caller = keyof typeof tokens | null
const api = (path: string, init: RequestInit = {}, as: Caller = null) =>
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
const send = (method: string, path: string, body: unknown, as: Caller = null) =>
  api(path, { method, body: JSON.stringify(body) }, as)

/** Entries in the order they were written, read as the site itself reads */
const entries = async (where: Where = {}) =>
  (
    await payload.find({
      collection: 'activity',
      where,
      sort: 'id',
      depth: 0,
      pagination: false,
    })
  ).docs as ActivityEntry[]
const about = (itemType: string, id: number | string) =>
  entries({ and: [{ itemType: { equals: itemType } }, { docId: { equals: String(id) } }] })
const count = async () => (await payload.count({ collection: 'activity' })).totalDocs
const newest = async () => (await entries()).at(-1)

const asEditor = () => ({ user: editor, overrideAccess: false }) as const

describe('the activity log', () => {
  it('records who created, changed and deleted an item, and which fields changed, not how', async () => {
    const created = await send('POST', '/speakers', { name: 'Paul Preacher' }, 'editor')
    expect(created.status).toBe(201)
    const { doc } = (await created.json()) as { doc: { id: number } }
    const bio = 'Born in Tarsus, a tentmaker by trade.'
    const updated = await send(
      'PATCH',
      `/speakers/${doc.id}`,
      { bio, role: 'Guest speaker' },
      'editor',
    )
    expect(updated.status).toBe(200)
    expect((await api(`/speakers/${doc.id}`, { method: 'DELETE' }, 'editor')).status).toBe(200)

    const log = await about('speakers', doc.id)
    expect(log).toEqual([
      expect.objectContaining({
        action: 'created',
        who: ED,
        user: editor.id,
        itemType: 'speakers',
        title: 'Paul Preacher',
        audience: 'editors',
        summary: `${ED} created “Paul Preacher” (Speaker)`,
      }),
      expect.objectContaining({
        action: 'updated',
        changedFields: ['role', 'bio'],
        summary: `${ED} updated “Paul Preacher” (Speaker)`,
      }),
      expect.objectContaining({ action: 'deleted', title: 'Paul Preacher', user: editor.id }),
    ])
    expect(log.every(({ createdAt }) => Date.now() - Date.parse(createdAt) < 60_000)).toBe(true)
    // Only the names of the fields: never what was in them
    expect(JSON.stringify(log)).not.toMatch(/Tarsus|Guest speaker/)
  })

  it("doesn't record a save that changes nothing", async () => {
    const series = await payload.create({
      collection: 'series',
      data: { title: 'Romans', slug: 'romans' },
      ...asEditor(),
    })
    const before = await count()
    await payload.update({
      collection: 'series',
      id: series.id,
      data: { title: 'Romans' },
      ...asEditor(),
    })
    expect(await count()).toBe(before)
  })

  it('counts a related document as its id, wherever it is and however it was filled in', () => {
    const fields = payload.collections.pages.config.flattenedFields
    // As a relationship's default populate fills a document in: no timestamps
    const filled = (id: number) => ({ id, title: `Item ${id}`, slug: `item-${id}` })
    const linkTo = (value: unknown) => ({
      root: {
        type: 'root',
        children: [
          {
            type: 'paragraph',
            children: [
              {
                type: 'link',
                fields: { linkType: 'internal', doc: { relationTo: 'posts', value } },
                children: [{ type: 'text', text: 'Read more' }],
              },
            ],
          },
        ],
      },
    })
    const page = (related: (id: number) => unknown, category = 3) => ({
      title: 'Home',
      hero: {
        type: 'lowImpact',
        media: related(4),
        links: [
          {
            id: 'l1',
            link: { type: 'reference', reference: { relationTo: 'pages', value: related(2) } },
          },
        ],
      },
      layout: [
        {
          id: 'b1',
          blockType: 'archive',
          relationTo: 'posts',
          categories: [related(1), related(category)],
          selectedDocs: [{ relationTo: 'posts', value: related(5) }],
        },
        { id: 'b2', blockType: 'content', columns: [{ id: 'c1', richText: linkTo(related(5)) }] },
      ],
      meta: { title: 'Home', image: related(4) },
    })
    const bare = page((id) => id)
    expect(changedFields(fields, bare, page(filled))).toEqual([])
    expect(changedFields(fields, bare, page(filled, 6))).toEqual(['layout'])
    expect(
      changedFields(fields, bare, { ...page(filled), meta: { title: 'Home', image: filled(7) } }),
    ).toEqual(['meta'])
  })

  it("names a field read access hides from some people when it changes, but not when it's hidden", () => {
    const fields = payload.collections.forms.config.flattenedFields
    const form = { title: 'Contact', emails: [{ id: 'e1', emailTo: 'office@example.test' }] }
    const changed = { ...form, emails: [{ id: 'e1', emailTo: 'pastor@example.test' }] }
    expect(changedFields(fields, form, changed)).toEqual(['emails'])
    // Left out of the document as someone who may not read it sees it: not known to have changed
    expect(changedFields(fields, form, { title: 'Contact' })).toEqual([])
  })

  describe('on a sermon, which has drafts', () => {
    let sermon: Sermon
    const status = async () => (await about('sermons', sermon.id)).map((e) => e.action)

    it('tells saving a draft, publishing and unpublishing apart', async () => {
      const draft = await send(
        'POST',
        '/sermons?draft=true',
        { title: 'Grace Abounds', date: '2026-02-01T16:00:00.000Z', _status: 'draft' },
        'editor',
      )
      expect(draft.status).toBe(201)
      sermon = ((await draft.json()) as { doc: Sermon }).doc
      const save = (body: object, draftFlag: boolean) =>
        send('PATCH', `/sermons/${sermon.id}${draftFlag ? '?draft=true' : ''}`, body, 'editor')

      await save({ description: 'First words', _status: 'draft' }, true)
      await save({ _status: 'published' }, false)
      // A draft of the published sermon: the site still shows it
      await save({ description: 'Second words', _status: 'draft' }, true)
      await save({ _status: 'published' }, false)
      // Publishing what the site already shows changes nothing
      await save({ _status: 'published' }, false)
      // The admin's Unpublish button
      await save({ _status: 'draft' }, false)
      await save({ description: 'Third words', _status: 'draft' }, true)
      await save({ _status: 'published' }, false)

      const log = await about('sermons', sermon.id)
      expect(log.map(({ action, changedFields }) => [action, changedFields])).toEqual([
        ['createdDraft', []],
        ['savedDraft', ['description']],
        // All of it is new to the site
        ['published', []],
        ['savedDraft', ['description']],
        // Compared with what the site showed, not with the draft before it
        ['published', ['description']],
        ['unpublished', []],
        ['savedDraft', ['description']],
        ['published', []],
      ])
      expect(log.map(({ summary }) => summary)).toContain(
        `${ED} saved a draft of “Grace Abounds” (Sermon)`,
      )
      expect(JSON.stringify(log)).not.toMatch(/words/)
    })

    it('records restoring an earlier version', async () => {
      const { docs } = await payload.findVersions({
        collection: 'sermons',
        where: {
          and: [
            { parent: { equals: sermon.id } },
            { 'version.description': { equals: 'First words' } },
            { 'version._status': { equals: 'published' } },
          ],
        },
        depth: 0,
      })
      await payload.restoreVersion({
        collection: 'sermons',
        id: docs[0].id,
        context: quiet(),
        ...asEditor(),
      })
      expect(await newest()).toMatchObject({
        action: 'restored',
        itemType: 'sermons',
        docId: String(sermon.id),
        changedFields: ['description'],
        who: ED,
      })
    })

    it("leaves out autosaves, which come every few seconds while a post's edited", async () => {
      const post = await payload.create({
        collection: 'posts',
        data: { title: 'Autosaved' },
        draft: true,
        context: quiet(),
        ...asEditor(),
      })
      expect(await newest()).toMatchObject({ action: 'createdDraft', title: 'Autosaved' })
      const before = await count()
      await payload.update({
        collection: 'posts',
        id: post.id,
        data: { title: 'Autosaved again' },
        draft: true,
        autosave: true,
        context: quiet(),
        ...asEditor(),
      })
      expect(await count()).toBe(before)
    })

    it('says when scheduled publishing published it, and who scheduled it', async () => {
      const later = await payload.create({
        collection: 'sermons',
        data: { title: 'Published Later', date: '2026-02-08T16:00:00.000Z' },
        draft: true,
        context: quiet(),
        ...asEditor(),
      })
      await payload.jobs.queue({
        task: 'schedulePublish',
        input: {
          type: 'publish',
          doc: { relationTo: 'sermons', value: later.id },
          user: { relationTo: 'users', value: editor.id },
        },
      })
      await payload.jobs.run()
      expect(await newest()).toMatchObject({
        action: 'published',
        docId: String(later.id),
        who: 'scheduled publishing (set up by Ed Editor, editor@example.test)',
        user: editor.id,
      })
    })

    it('records deleting it', async () => {
      expect((await api(`/sermons/${sermon.id}`, { method: 'DELETE' }, 'editor')).status).toBe(200)
      expect(await status()).toContain('deleted')
    })
  })

  describe('on a sermon with a speaker and a series', () => {
    let speaker: number
    let series: number
    let day = 0
    const publish = async (title: string) =>
      payload.create({
        collection: 'sermons',
        data: {
          title,
          // Made from the date and title
          slug: '',
          // A day of its own: two published sermons for the same service would be turned away
          date: new Date(Date.UTC(2026, 4, 3 + 7 * ++day, 16)).toISOString(),
          speaker,
          series,
          description: 'First words',
          _status: 'published',
        },
        context: quiet(),
        ...asEditor(),
      })
    const many = (id: number, query = '') => `/sermons?where[id][equals]=${id}${query}`

    beforeAll(async () => {
      speaker = (
        await payload.create({
          collection: 'speakers',
          data: { name: 'Peter Fisher', slug: 'peter-fisher' },
        })
      ).id
      series = (
        await payload.create({ collection: 'series', data: { title: 'Acts', slug: 'acts' } })
      ).id
    })

    it("doesn't take its speaker and series, filled in, for a change", async () => {
      const sermon = await publish('Filled In')
      const before = await count()
      // Read back at the default depth, with the speaker and series filled in
      const updated = await payload.update({
        collection: 'sermons',
        id: sermon.id,
        data: { title: 'Filled In' },
        context: quiet(),
        ...asEditor(),
      })
      expect(updated.speaker).toMatchObject({ id: speaker, name: 'Peter Fisher' })
      expect(await count()).toBe(before)
      const res = await send('PATCH', `/sermons/${sermon.id}`, { title: 'Filled In' }, 'editor')
      expect(res.status).toBe(200)
      expect(await count()).toBe(before)
    })

    it('records publishing and unpublishing many at once, as the list view does', async () => {
      const sermon = await publish('Many At Once')
      const draft = await send(
        'PATCH',
        `/sermons/${sermon.id}?draft=true`,
        { description: 'Second words', _status: 'draft' },
        'editor',
      )
      expect(draft.status).toBe(200)
      // The list view's Publish: the draft flag, with the status published
      const published = await send(
        'PATCH',
        many(sermon.id, '&draft=true'),
        {
          _status: 'published',
        },
        'editor',
      )
      expect(published.status).toBe(200)
      // Again, with nothing new to publish
      await send('PATCH', many(sermon.id, '&draft=true'), { _status: 'published' }, 'editor')
      // Edit many's Publish changes
      await send(
        'PATCH',
        many(sermon.id, '&draft=true'),
        { description: 'Third words', _status: 'published' },
        'editor',
      )
      // The list view's Unpublish
      const unpublished = await send('PATCH', many(sermon.id), { _status: 'draft' }, 'editor')
      expect(unpublished.status).toBe(200)

      const log = await about('sermons', sermon.id)
      expect(log.map(({ action, changedFields }) => [action, changedFields])).toEqual([
        ['createdPublished', []],
        ['savedDraft', ['description']],
        ['published', ['description']],
        ['published', ['description']],
        ['unpublished', []],
      ])
      const live = await payload.findByID({ collection: 'sermons', id: sermon.id, draft: false })
      expect(live._status).toBe('draft')
    })

    it('records restoring an earlier version through the REST API, naming only what changed', async () => {
      const sermon = await publish('Restored Over REST')
      await payload.update({
        collection: 'sermons',
        id: sermon.id,
        data: { description: 'Better words' },
        context: quiet(),
        ...asEditor(),
      })
      const { docs } = await payload.findVersions({
        collection: 'sermons',
        where: {
          and: [
            { parent: { equals: sermon.id } },
            { 'version.description': { equals: 'First words' } },
          ],
        },
        depth: 0,
      })
      // Without a depth, as the admin restores: the speaker and series come back filled in
      const res = await api(`/sermons/versions/${docs[0].id}`, { method: 'POST' }, 'editor')
      expect(res.status).toBe(200)
      expect(await newest()).toMatchObject({
        action: 'restored',
        docId: String(sermon.id),
        changedFields: ['description'],
      })
    })

    it('says when restoring an earlier draft takes a sermon off the site', async () => {
      const sermon = await publish('Restored Draft')
      await send(
        'PATCH',
        `/sermons/${sermon.id}?draft=true`,
        { description: 'Draft words', _status: 'draft' },
        'editor',
      )
      const { docs } = await payload.findVersions({
        collection: 'sermons',
        where: {
          and: [{ parent: { equals: sermon.id } }, { 'version._status': { equals: 'draft' } }],
        },
        depth: 0,
      })
      // As the admin's Restore does it, with and without Restore as draft
      const restore = async (query = '') =>
        expect(
          (await api(`/sermons/versions/${docs[0].id}${query}`, { method: 'POST' }, 'editor'))
            .status,
        ).toBe(200)
      const live = async () =>
        (await payload.findByID({ collection: 'sermons', id: sermon.id, draft: false }))._status

      // Restore as draft leaves the site as it was
      await restore('?draft=true')
      expect(await newest()).toMatchObject({ action: 'restoredDraft', docId: String(sermon.id) })
      expect(await live()).toBe('published')

      // Restore makes the sermon itself that draft
      await restore()
      expect(await newest()).toMatchObject({
        action: 'restoredUnpublished',
        docId: String(sermon.id),
        summary: `${ED} restored an earlier draft of “Restored Draft” (Sermon), taking it off the site`,
      })
      expect(await live()).toBe('draft')

      // Restored again over the draft it is now, it takes nothing off the site
      await restore()
      expect(await newest()).toMatchObject({ action: 'restoredDraft', docId: String(sermon.id) })
    })
  })

  describe('on media, an upload', () => {
    let staticDir: string | undefined
    let tempDir: string
    const image = async (background: string, name: string) => {
      const data = await sharp({ create: { width: 8, height: 8, channels: 3, background } })
        .png()
        .toBuffer()
      return { data, mimetype: 'image/png', name, size: data.length }
    }

    beforeAll(() => {
      const upload = payload.collections.media.config.upload
      staticDir = upload.staticDir
      tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-activity-'))
      upload.staticDir = tempDir
    })

    afterAll(() => {
      payload.collections.media.config.upload.staticDir = staticDir
      rmSync(tempDir, { recursive: true, force: true })
    })

    it('names a new file, and only the fields that changed', async () => {
      const media = await payload.create({
        collection: 'media',
        data: { alt: 'A red square' },
        file: await image('#c00', 'red-square.png'),
        context: quiet(),
        ...asEditor(),
      })
      expect(await newest()).toMatchObject({ action: 'created', title: 'red-square.png' })

      const res = await send('PATCH', `/media/${media.id}`, { alt: 'A small red square' }, 'editor')
      expect(res.status).toBe(200)
      expect(await newest()).toMatchObject({ action: 'updated', changedFields: ['alt'] })

      const before = await count()
      await payload.update({
        collection: 'media',
        id: media.id,
        data: { alt: 'A small red square' },
        context: quiet(),
        ...asEditor(),
      })
      expect(await count()).toBe(before)

      await payload.update({
        collection: 'media',
        id: media.id,
        data: {},
        file: await image('#00c', 'blue-square.png'),
        context: quiet(),
        ...asEditor(),
      })
      expect(await newest()).toMatchObject({
        action: 'updated',
        docId: String(media.id),
        changedFields: ['file'],
      })
      await payload.delete({ collection: 'media', id: media.id, context: quiet() })
    })
  })

  it('records a change to the header, a global', async () => {
    await payload.updateGlobal({
      slug: 'header',
      data: { navItems: [{ link: { type: 'custom', url: '/sermons', label: 'Sermons' } }] },
      context: quiet(),
      ...asEditor(),
    })
    expect(await newest()).toMatchObject({
      action: 'updated',
      itemType: 'header',
      docId: null,
      title: 'Header',
      changedFields: ['navItems'],
      who: ED,
      audience: 'editors',
    })
  })

  it('records media folders, which Payload adds after the plugins', async () => {
    const folder = await payload.create({
      collection: 'payload-folders',
      data: { name: 'Easter 2026', folderType: ['media'] },
      ...asEditor(),
    })
    expect(await newest()).toMatchObject({
      action: 'created',
      itemType: 'payload-folders',
      docId: String(folder.id),
      summary: `${ED} created “Easter 2026” (Folder)`,
    })
  })

  it('records a GroupMe post once, not the answer GroupMe gave', async () => {
    const post = await payload.create({
      collection: 'groupme-posts',
      data: { text: 'Picnic on Sunday', summary: 'Picnic on Sunday', outcome: 'sending' },
      ...asEditor(),
      overrideAccess: true,
    })
    const before = await count()
    await payload.update({
      collection: 'groupme-posts',
      id: post.id,
      data: { outcome: 'sent' },
      overrideAccess: true,
    })
    expect(await count()).toBe(before)
    expect(await about('groupme-posts', post.id)).toEqual([
      expect.objectContaining({ action: 'created', title: 'Picnic on Sunday', who: ED }),
    ])
  })

  it('names the script that made a change, or the site itself', async () => {
    await payload.create({
      collection: 'series',
      data: { title: 'Imported', slug: 'imported' },
      context: IMPORT_CONTEXT,
    })
    expect(await newest()).toMatchObject({ who: 'the sermon import', user: null })

    await payload.create({
      collection: 'series',
      data: { title: 'Scripted', slug: 'scripted' },
      context: { [ACTIVITY_ACTOR]: 'a test script' },
    })
    expect(await newest()).toMatchObject({ who: 'a test script', title: 'Scripted' })

    await payload.create({ collection: 'series', data: { title: 'Unnamed', slug: 'unnamed' } })
    expect(await newest()).toMatchObject({ who: 'the system', title: 'Unnamed' })

    // Only on purpose
    const before = await count()
    await payload.create({
      collection: 'series',
      data: { title: 'Left out', slug: 'left-out' },
      context: { [SKIP_ACTIVITY]: true },
    })
    expect(await count()).toBe(before)
  })

  it('records a form submission as "a visitor submitted" the form, without the answers', async () => {
    const form = await payload.create({
      collection: 'forms',
      data: {
        title: 'Prayer request',
        confirmationType: 'redirect',
        redirect: { url: '/thanks' },
        fields: [{ blockType: 'textarea', name: 'request', label: 'Request' }],
      },
      user: admin,
      overrideAccess: false,
    })
    const res = await send('POST', '/form-submissions', {
      form: form.id,
      submissionData: [
        { field: 'request', value: 'Please pray for my neighbor Joan' },
        { field: 'email', value: 'visitor@example.test' },
      ],
    })
    expect(res.status).toBe(201)
    const entry = await newest()
    expect(entry).toMatchObject({
      action: 'submitted',
      who: 'a visitor',
      user: null,
      itemType: 'form-submissions',
      title: 'Prayer request',
      changedFields: [],
      audience: 'admins',
      summary: 'A visitor submitted the form “Prayer request”',
    })
    expect(JSON.stringify(entry)).not.toMatch(/Joan|visitor@example/)
  })

  it("names a change to a form's emails, which say who receives its submissions", async () => {
    const form = await payload.create({
      collection: 'forms',
      data: {
        title: 'Contact us',
        confirmationType: 'redirect',
        redirect: { url: '/thanks' },
        fields: [{ blockType: 'textarea', name: 'message', label: 'Message' }],
      },
      user: admin,
      overrideAccess: false,
    })
    const res = await send(
      'PATCH',
      `/forms/${form.id}`,
      { emails: [{ emailTo: 'office@example.test', subject: 'A message from the website' }] },
      'admin',
    )
    expect(res.status).toBe(200)
    const entry = await newest()
    expect(entry).toMatchObject({
      action: 'updated',
      itemType: 'forms',
      docId: String(form.id),
      changedFields: ['emails'],
      who: ADA,
    })
    expect(JSON.stringify(entry)).not.toContain('office@example.test')
  })

  it('names the account beside the name, which anyone can give their account', async () => {
    await payload.update({
      collection: 'users',
      id: editor.id,
      data: { name: 'Ada Admin' },
      user: editor,
      overrideAccess: false,
    })
    try {
      const editorAsAda = { ...editor, name: 'Ada Admin' }
      await payload.create({
        collection: 'series',
        data: { title: 'Borrowed Name', slug: 'borrowed-name' },
        user: editorAsAda,
        overrideAccess: false,
      })
      expect(await newest()).toMatchObject({
        who: 'Ada Admin (editor@example.test)',
        user: editor.id,
        summary: 'Ada Admin (editor@example.test) created “Borrowed Name” (Series)',
      })
    } finally {
      await payload.update({ collection: 'users', id: editor.id, data: { name: 'Ed Editor' } })
    }
    const { defaultColumns } = payload.collections.activity.config.admin
    expect(defaultColumns?.slice(1, 3)).toEqual(['who', 'user'])
  })

  it('keeps account changes for admins, naming a password change without the password', async () => {
    const res = await send('PATCH', `/users/${editor.id}`, { roles: ['editor', 'admin'] }, 'admin')
    expect(res.status).toBe(200)
    expect(await newest()).toMatchObject({
      action: 'updated',
      itemType: 'users',
      docId: String(editor.id),
      title: 'Ed Editor',
      changedFields: ['roles'],
      who: ADA,
      audience: 'admins',
    })
    await payload.update({ collection: 'users', id: editor.id, data: { roles: ['editor'] } })

    const other = await payload.create({
      collection: 'users',
      data: { email: 'other@example.test', password, name: 'Olive Other' },
      user: admin,
      overrideAccess: false,
    })
    expect(await newest()).toMatchObject({ action: 'created', title: 'Olive Other' })
    await send('PATCH', `/users/${other.id}`, { password: 'a-brand-new-password' }, 'admin')
    const changed = await newest()
    expect(changed).toMatchObject({ action: 'updated', changedFields: ['password'] })
    expect(JSON.stringify(changed)).not.toContain('a-brand-new-password')
  })

  // An entry linking to the account would fail: on PostgreSQL that rolls back the whole delete,
  // while the admin is told it worked. CI runs these on PostgreSQL too.
  describe('when an admin deletes their own account', () => {
    // Ada stays an admin, so the site keeps one when these go
    const anAdmin = (name: string, email: string) =>
      payload.create({ collection: 'users', data: { email, password, name, roles: ['admin'] } })
    const gone = async (id: number) =>
      !(await payload.findByID({ collection: 'users', id, disableErrors: true }))

    it('deletes it, and names them without linking to it', async () => {
      const lee = await anAdmin('Lee Leaving', 'lee@example.test')
      await payload.delete({ collection: 'users', id: lee.id, user: lee, overrideAccess: false })
      expect(await gone(lee.id)).toBe(true)
      expect((await about('users', lee.id)).at(-1)).toMatchObject({
        action: 'deleted',
        who: 'Lee Leaving (lee@example.test)',
        user: null,
        title: 'Lee Leaving',
        audience: 'admins',
      })

      // Someone else's still links to the admin who deleted it
      const otto = await anAdmin('Otto Other', 'otto@example.test')
      await payload.delete({ collection: 'users', id: otto.id, user: admin, overrideAccess: false })
      expect(await gone(otto.id)).toBe(true)
      expect((await about('users', otto.id)).at(-1)).toMatchObject({
        action: 'deleted',
        who: ADA,
        user: admin.id,
      })
    })

    it('deletes it along with others, naming them in every entry', async () => {
      const max = await anAdmin('Max Many', 'max@example.test')
      const mo = await anAdmin('Mo More', 'mo@example.test')
      // As the list view deletes the accounts ticked, each one's hooks side by side
      const { errors } = await payload.delete({
        collection: 'users',
        where: { id: { in: [max.id, mo.id] } },
        user: max,
        overrideAccess: false,
      })
      expect(errors).toEqual([])
      expect([await gone(max.id), await gone(mo.id)]).toEqual([true, true])
      for (const { id } of [max, mo]) {
        expect((await about('users', id)).at(-1)).toMatchObject({
          action: 'deleted',
          who: 'Max Many (max@example.test)',
          user: null,
        })
      }
    })
  })

  describe('signing in', () => {
    let account: User
    const email = 'careless@example.test'
    const signIn = (body: object) => send('POST', '/users/login', body)

    beforeAll(async () => {
      account = await payload.create({
        collection: 'users',
        data: { email, password, name: 'Carl Careless' },
      })
    })

    it('records signing in', async () => {
      expect((await signIn({ email: 'editor@example.test', password })).status).toBe(200)
      expect(await newest()).toMatchObject({
        action: 'signedIn',
        who: ED,
        user: editor.id,
        itemType: 'users',
        docId: String(editor.id),
        audience: 'admins',
      })
    })

    it('records a wrong password and an unknown email, with the email typed, hidden unless an account’s', async () => {
      expect((await signIn({ email: ' Careless@Example.test', password: 'guess-1' })).status).toBe(
        401,
      )
      expect(await newest()).toMatchObject({
        action: 'signInFailed',
        who: 'someone',
        user: null,
        itemType: 'users',
        docId: String(account.id),
        title: 'Carl Careless',
        email: 'Careless@Example.test',
        detail: 'Wrong password',
        audience: 'admins',
      })

      expect((await signIn({ email: 'nobody@example.test', password: 'guess-2' })).status).toBe(401)
      expect(await newest()).toMatchObject({
        action: 'signInFailed',
        itemType: null,
        docId: null,
        email: 'n***@example.test',
        detail: 'No account has that email',
      })
      expect(JSON.stringify(await entries())).not.toContain('nobody@')

      // A password typed in the email box isn't kept, even one with an @ and a dot in it
      for (const typed of ['Hunter2-secret', 'P@ss.w0rd', 'John@3.16', 'Grace@Coloma.7!']) {
        expect((await signIn({ email: typed, password: 'guess-x' })).status).toBe(401)
        expect(await newest()).toMatchObject({
          action: 'signInFailed',
          email: null,
          detail: 'What was typed isn’t an email address, so it isn’t kept',
        })
      }
      expect(JSON.stringify(await entries())).not.toMatch(/Hunter2|P@ss|John@|Grace@/)
    })

    it('records the attempt that locks an account, and attempts while it is locked', async () => {
      // One wrong password above; the fifth locks the account
      for (let i = 2; i <= 5; i++) {
        expect((await signIn({ email, password: `guess-${i}` })).status).toBe(401)
      }
      const log = await about('users', account.id)
      expect(log.slice(-2)).toMatchObject([
        { action: 'signInFailed', detail: 'Wrong password' },
        {
          action: 'lockedOut',
          detail: 'Nobody can sign in to it for 15 minutes',
          summary: 'Carl Careless was locked out after too many wrong passwords',
        },
      ])
      // Even the right password can't get in now
      expect((await signIn({ email, password })).status).toBe(401)
      expect(await newest()).toMatchObject({
        action: 'signInFailed',
        detail: 'The account is locked',
      })
      // No password ever reaches the log
      expect(JSON.stringify(await entries())).not.toMatch(/guess-|activity-test-password/)
    })

    it('records an admin unlocking it', async () => {
      expect((await send('POST', '/users/unlock', { email }, 'admin')).status).toBe(200)
      expect(await newest()).toMatchObject({
        action: 'unlocked',
        who: ADA,
        user: admin.id,
        docId: String(account.id),
      })
    })

    it('records asking for a password reset and resetting it, but not the sign-in that follows', async () => {
      expect((await send('POST', '/users/forgot-password', { email })).status).toBe(200)
      expect(await newest()).toMatchObject({
        action: 'resetRequested',
        who: 'someone',
        docId: String(account.id),
        summary: 'Someone asked for a password reset for Carl Careless',
      })
      const { resetPasswordToken: token } = await payload.findByID({
        collection: 'users',
        id: account.id,
        showHiddenFields: true,
      })
      const reset = await send('POST', '/users/reset-password', {
        token,
        password: 'a-better-password',
      })
      expect(reset.status).toBe(200)
      const log = await about('users', account.id)
      expect(log.at(-1)).toMatchObject({
        action: 'passwordReset',
        who: 'Carl Careless (careless@example.test)',
        user: account.id,
      })
      expect(log.at(-2)?.action).toBe('resetRequested')
      // Asking for a reset saves a token on the account, which is no change anyone made
      expect(log.filter(({ action }) => action === 'updated')).toEqual([])
    })
  })

  describe('who can see it', () => {
    it('shows editors the content changes only', async () => {
      const all = await entries()
      const forAdmins = all.filter(({ audience }) => audience === 'admins')
      expect(forAdmins.length).toBeGreaterThan(0)

      const res = await api('/activity?depth=0&limit=100&sort=id', {}, 'editor')
      expect(res.status).toBe(200)
      const { docs } = (await res.json()) as { docs: ActivityEntry[] }
      expect(docs.length).toBe(all.length - forAdmins.length)
      expect(docs.every(({ audience }) => audience === 'editors')).toBe(true)
      expect(
        (await api(`/activity/${forAdmins[0].id}`, {}, 'editor')).status,
      ).toBeGreaterThanOrEqual(400)

      const adminRes = await api('/activity?depth=0&limit=100', {}, 'admin')
      expect(((await adminRes.json()) as { totalDocs: number }).totalDocs).toBe(all.length)
      // Visitors see nothing
      expect((await api('/activity')).status).toBe(403)
    })

    it('lets nobody add, change or remove an entry, admins included', async () => {
      const entry = (await newest())!
      const tries = [
        api('/activity', { method: 'POST', body: JSON.stringify({ action: 'deleted' }) }, 'admin'),
        send('PATCH', `/activity/${entry.id}`, { who: 'Somebody Else' }, 'admin'),
        api(`/activity/${entry.id}`, { method: 'DELETE' }, 'admin'),
      ]
      for (const res of await Promise.all(tries)) expect(res.status).toBe(403)
      expect(await payload.findByID({ collection: 'activity', id: entry.id })).toEqual(entry)
    })

    it('shows the latest entries each person may see on the dashboard', async () => {
      await send('POST', '/users/login', { email: 'admin@example.test', password })
      const render = async (user: User) =>
        renderToStaticMarkup(
          (await RecentActivity({ payload, user: { ...user, collection: 'users' } as TypedUser }))!,
        )
      const forAdmin = await render(admin)
      expect(forAdmin).toContain('Recent activity')
      expect(forAdmin).toContain(`${ADA} signed in`)
      const forEditor = await render(editor)
      expect(forEditor).toContain('Recent activity')
      expect(forEditor).not.toContain('signed in')
      expect(forEditor).toContain('/admin/globals/header')
    })
  })

  it('records an editor saying whose voice a recording is, and taking it back', async () => {
    const speakerId = (
      await payload.create({
        collection: 'speakers',
        data: { name: 'Mark Black', slug: 'mark-black' },
        context: quiet(),
      })
    ).id
    // Straight in the database, as no file is needed here
    const now = new Date().toISOString()
    const recording = await payload.db.create({
      collection: 'sermon-audio',
      data: { filename: 'mark-black.mp3', mimeType: 'audio/mpeg', createdAt: now, updatedAt: now },
    })
    const say = (speaker: unknown) =>
      send('POST', '/sermons/voice-confirm', { audio: recording.id, speaker }, 'editor')

    expect((await say(speakerId)).status).toBe(200)
    expect(await newest()).toMatchObject({
      action: 'speakerConfirmed',
      who: ED,
      user: editor.id,
      itemType: 'sermon-audio',
      docId: String(recording.id),
      title: 'mark-black.mp3',
      changedFields: ['speakerConfirmed'],
      audience: 'editors',
      summary: `${ED} confirmed the speaker of “mark-black.mp3” (Sermon audio)`,
    })
    expect((await say(null)).status).toBe(200)
    expect(await newest()).toMatchObject({
      action: 'speakerUnconfirmed',
      docId: String(recording.id),
      summary: `${ED} took back the speaker confirmation of “mark-black.mp3” (Sermon audio)`,
    })
    // Taking back what nobody said changes nothing
    const before = await count()
    expect((await say(null)).status).toBe(200)
    expect(await count()).toBe(before)
  })

  it("still saves when the log can't be written", async () => {
    const create = payload.db.create.bind(payload.db)
    const failing = vi
      .spyOn(payload.db, 'create')
      .mockImplementation(async (args) =>
        args.collection === 'activity' ? Promise.reject(new Error('No room')) : create(args),
      )
    const warn = vi.spyOn(payload.logger, 'warn')
    try {
      const before = await count()
      const series = await payload.create({
        collection: 'series',
        data: { title: 'Saved Anyway', slug: 'saved-anyway' },
        ...asEditor(),
      })
      const updated = await payload.update({
        collection: 'series',
        id: series.id,
        data: { title: 'Saved Anyway, Again' },
        ...asEditor(),
      })
      expect(updated.title).toBe('Saved Anyway, Again')
      expect((await payload.findByID({ collection: 'series', id: series.id })).title).toBe(
        'Saved Anyway, Again',
      )
      expect(await count()).toBe(before)
      expect(warn).toHaveBeenCalledWith(
        expect.objectContaining({
          msg: expect.stringContaining("Couldn't add to the activity log"),
        }),
      )
    } finally {
      failing.mockRestore()
      warn.mockRestore()
    }
  })

  it('covers every collection people edit, and leaves out only the derived and internal ones', () => {
    const activity = payload.collections.activity.config
    const itemType = activity.fields.find((f) => 'name' in f && f.name === 'itemType')
    const logged = (itemType as { options: { value: string }[] }).options.map((o) => o.value)
    const notLogged = payload.config.collections
      .map(({ slug }) => slug)
      .filter((slug) => !logged.includes(slug))
    expect(notLogged.sort()).toEqual(
      [
        'activity',
        'old-site-records',
        'payload-jobs',
        'payload-kv',
        'payload-locked-documents',
        'payload-migrations',
        'payload-preferences',
        'search',
        'voiceprints',
      ].sort(),
    )
    expect(logged).toEqual(expect.arrayContaining(['header', 'footer', 'payload-folders']))
  })
})
