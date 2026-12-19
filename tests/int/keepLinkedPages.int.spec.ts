// @vitest-environment node
import { handleEndpoints, type Field, type Payload } from 'payload'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'

import { Pages } from '@/collections/Pages'
import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>
let token: string
// Hooks would otherwise ask Next.js to revalidate pages. A new one each time: Payload keeps
// notes in it, and a restore's would change how later saves are checked.
const quiet = () => ({ disableRevalidate: true })

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('keepLinkedPages'))
  const credentials = { email: 'pages@example.test', password: 'linked-pages-test-password' }
  await payload.create({
    collection: 'users',
    data: { ...credentials, name: 'Pat Pages', roles: ['pages'] },
  })
  token = (await payload.login({ collection: 'users', data: credentials })).token!
})

afterAll(async () => {
  await stop?.()
})

// The Header's menu links, as [words, address]
const setMenu = (links: [label: string, url: string][]) =>
  payload.updateGlobal({
    slug: 'header',
    data: { navItems: links.map(([label, url]) => ({ link: { label, url, newTab: false } })) },
    context: quiet(),
  })

let made = 0
// A page, published unless told otherwise, at /<slug>
const page = async (slug: string, { published = true } = {}) =>
  (
    await payload.create({
      collection: 'pages',
      data: {
        title: `Page ${++made}`,
        slug,
        generateSlug: false,
        layout: [{ blockType: 'pageHeading', size: 'short' }],
        _status: published ? 'published' : 'draft',
      },
      context: quiet(),
    })
  ).id

// What the site shows of the page: the document itself
const live = async (id: number) => {
  const doc = await payload.findByID({ collection: 'pages', id, draft: false, depth: 0 })
  return { _status: doc._status, slug: doc.slug }
}

const update = (id: number, data: Record<string, unknown>, options = {}) =>
  payload.update({ collection: 'pages', id, data, context: quiet(), ...options })

const ONE_LINK =
  'The menu link “Missions” goes to /missions. Change or remove it first, in Header > Menu ' +
  'links, or it’d lead nowhere.'

const turnedAway = (message: string) => ({ status: 409, message })

// The latest draft version of a page: the pending draft
const pendingDraft = async (id: number) =>
  (
    await payload.findVersions({
      collection: 'pages',
      where: { and: [{ parent: { equals: id } }, { 'version._status': { equals: 'draft' } }] },
      sort: '-updatedAt',
      depth: 0,
      limit: 1,
    })
  ).docs[0].id

// As the admin sends it: Payload's Local API can't restore as a draft
const api = (path: string, method: string, body?: unknown) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api/${path}`, {
      method,
      headers: { Authorization: `JWT ${token}`, 'Content-Type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    }),
  })

describe('a published page the menu links to', () => {
  let id: number

  beforeEach(async () => {
    // A fresh page each time, with the menu linking to it
    await setMenu([])
    await payload.delete({ collection: 'pages', where: { id: { exists: true } }, context: quiet() })
    await setMenu([
      ['About Us', '/about'],
      ['Missions', '/missions'],
    ])
    id = await page('missions')
  })

  it('can’t be unpublished, moved to another address or deleted, naming the link', async () => {
    await expect(update(id, { _status: 'draft' })).rejects.toMatchObject(turnedAway(ONE_LINK))
    await expect(update(id, { slug: 'outreach', _status: 'published' })).rejects.toMatchObject(
      turnedAway(ONE_LINK),
    )
    await expect(
      payload.delete({ collection: 'pages', id, context: quiet() }),
    ).rejects.toMatchObject(turnedAway(ONE_LINK))
    expect(await live(id)).toEqual({ _status: 'published', slug: 'missions' })
  })

  it('says so in the admin, as its Unpublish button sends it', async () => {
    const res = await api(`pages/${id}?depth=0&unpublishAllLocales=false`, 'PATCH', {
      _status: 'draft',
    })
    expect(res.status).toBe(409)
    expect((await res.json()).errors[0].message).toBe(ONE_LINK)
    expect((await live(id))._status).toBe('published')
  })

  it('can have drafts and autosaves, even at another address, and be published again', async () => {
    await update(id, { title: 'Missions abroad' }, { draft: true, autosave: true })
    await update(id, { slug: 'outreach' }, { draft: true })
    await update(id, { slug: 'missions', _status: 'published' })
    expect(await live(id)).toEqual({ _status: 'published', slug: 'missions' })
  })

  it('with a draft at another address pending, still can’t be unpublished, or have it published or restored over it', async () => {
    await update(id, { slug: 'outreach' }, { draft: true })
    // Payload hands these the pending draft as the page, which isn't published
    await expect(update(id, { _status: 'draft' })).rejects.toMatchObject(turnedAway(ONE_LINK))
    await expect(update(id, { _status: 'published' })).rejects.toMatchObject(turnedAway(ONE_LINK))
    await expect(
      payload.restoreVersion({ collection: 'pages', id: await pendingDraft(id), context: quiet() }),
    ).rejects.toMatchObject(turnedAway(ONE_LINK))
    expect(await live(id)).toEqual({ _status: 'published', slug: 'missions' })

    // Restoring it as a draft leaves the site as it was
    const res = await api(`pages/versions/${await pendingDraft(id)}?draft=true`, 'POST')
    expect(res.status).toBe(200)
    expect(await live(id)).toEqual({ _status: 'published', slug: 'missions' })
  })

  it('is skipped, saying why, when several pages are unpublished at once', async () => {
    const other = await page('outreach')
    const { docs, errors } = await payload.update({
      collection: 'pages',
      where: { id: { in: [id, other] } },
      data: { _status: 'draft' },
      context: quiet(),
    })
    expect(docs.map((doc) => doc.id)).toEqual([other])
    expect(errors).toEqual([expect.objectContaining({ id, message: ONE_LINK })])
    expect((await live(id))._status).toBe('published')
  })

  it('counts a link to a part of it, or with a query, and names every link', async () => {
    await setMenu([
      ['Trips', '/missions#trips'],
      ['Giving', '/missions/?give=1'],
      ['Missionaries', '/missions'],
    ])
    await expect(update(id, { _status: 'draft' })).rejects.toMatchObject(
      turnedAway(
        'The menu links “Trips”, “Giving” and “Missionaries” go to /missions. Change or remove ' +
          'them first, in Header > Menu links, or they’d lead nowhere.',
      ),
    )
  })

  it('can be unpublished, moved and deleted once the menu no longer links to it', async () => {
    // Another page whose address starts the same, and another website's, don't count
    await setMenu([
      ['Missionaries', '/missionaries'],
      ['Mission board', 'https://example.org/missions'],
    ])
    await update(id, { slug: 'outreach', _status: 'published' })
    expect(await live(id)).toEqual({ _status: 'published', slug: 'outreach' })
    await update(id, { _status: 'draft' })
    expect((await live(id))._status).toBe('draft')
    await payload.delete({ collection: 'pages', id, context: quiet() })
  })
})

describe('a page the menu links to that isn’t published', () => {
  it('can be moved and deleted', async () => {
    await setMenu([['Prayer', '/prayer']])
    const id = await page('prayer', { published: false })
    await update(id, { slug: 'prayer-requests' })
    expect(await live(id)).toEqual({ _status: 'draft', slug: 'prayer-requests' })
    await payload.delete({ collection: 'pages', id, context: quiet() })
    await expect(payload.findByID({ collection: 'pages', id, disableErrors: true })).resolves.toBe(
      null,
    )
  })
})

describe('a page’s Address', () => {
  it('warns, under the field, that changing it breaks links to the old address', () => {
    const slug = Pages.fields
      .flatMap((field) => (field.type === 'row' ? field.fields : [field]))
      .find((field): field is Field & { name: string } => 'name' in field && field.name === 'slug')
    expect(slug).toMatchObject({
      label: 'Address',
      admin: {
        description:
          'The end of the page’s web address: “missions” puts it at /missions. Made from the ' +
          'title until you change it. Once the page is published and linked, changing this ' +
          'breaks links to the old address.',
        // Payload's own slug component leaves the help out
        components: { Field: { path: '@/fields/AddressField#AddressField' } },
      },
    })
  })
})
