// @vitest-environment node
// Where a Media item is used, and deleting one that's used turned away (src/media/usage.ts), with
// the list in its sidebar (src/media/UsedIn.tsx)
import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { createLocalReq, handleEndpoints, type Payload, type PayloadRequest } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import sharp from 'sharp'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { samplePdf } from '@/bulletins/preview/samplePdf'
import { sundayValue } from '@/bulletins/sunday'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import { HOME_DEFAULTS } from '@/HomePage/defaults'
import { mediaFields, mediaUsage, stillUsedMessage } from '@/media/usage'
import { UsedIn } from '@/media/UsedIn'
import type { Media } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

vi.setConfig({ testTimeout: 60_000 })

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>
let token = ''
const dirs: Record<'bulletins' | 'media', { original?: string; temp: string }> = {
  bulletins: { temp: '' },
  media: { temp: '' },
}

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('media-usage'))
  // Uploads go to folders of the test's own, not the project's public/
  for (const slug of ['bulletins', 'media'] as const) {
    const upload = payload.collections[slug].config.upload
    dirs[slug].original = upload.staticDir
    dirs[slug].temp = mkdtempSync(path.join(os.tmpdir(), `cbc-usage-${slug}-`))
    upload.staticDir = dirs[slug].temp
  }
  const account = {
    email: 'pages@example.test',
    name: 'Pat Pages',
    password: 'media-usage-test',
    roles: ['pages' as const],
  }
  await payload.create({ collection: 'users', data: account })
  token = (await payload.login({ collection: 'users', data: account })).token!
})

afterAll(async () => {
  for (const slug of ['bulletins', 'media'] as const) {
    if (payload) payload.collections[slug].config.upload.staticDir = dirs[slug].original
    if (dirs[slug].temp) rmSync(dirs[slug].temp, { recursive: true, force: true })
  }
  await stop?.()
})

const quiet = { disableRevalidate: true }

// Each test starts with nothing using any item: what the last one chose is taken off (with their
// versions, for pages), then Media is emptied
beforeEach(async () => {
  for (const collection of ['pages', 'speakers', 'bulletins'] as const) {
    await payload.delete({ collection, where: { id: { exists: true } }, context: quiet })
  }
  await payload.updateGlobal({
    slug: 'home-page',
    data: {
      _status: 'published',
      hero: { ...HOME_DEFAULTS.hero, photo: null },
      community: { ...HOME_DEFAULTS.community, photos: [] },
    },
    context: quiet,
  })
  await payload.updateGlobal({
    slug: 'about-page',
    data: { constitution: { label: 'Read Our Constitution', file: null } },
    draft: true,
    context: quiet,
  })
  await payload.db.deleteMany({ collection: 'media', where: {} })
})

let count = 0
/** A small photo in Media */
async function addPhoto(alt = 'A photo'): Promise<Media> {
  const png = await sharp({
    create: { width: 40, height: 30, channels: 3, background: '#1a3049' },
  })
    .png()
    .toBuffer()
  return payload.create({
    collection: 'media',
    data: { alt },
    file: { data: png, mimetype: 'image/png', name: `photo-${++count}.png`, size: png.length },
  })
}

async function addPdf(): Promise<Media> {
  const pdf = Buffer.from(samplePdf({ heading: 'Constitution' }))
  return payload.create({
    collection: 'media',
    data: {},
    file: { data: pdf, mimetype: 'application/pdf', name: `file-${++count}.pdf`, size: pdf.length },
  })
}

const reqOf = async (): Promise<PayloadRequest> => createLocalReq({}, payload)
const usage = async (id: number) => mediaUsage(await reqOf(), id)

/** A page in Pages, its heading first and a Photo and text section with `photo` second */
const page = (title: string, photo: number, status: 'published' | 'draft' = 'published') => ({
  title,
  slug: title.toLowerCase(),
  _status: status,
  layout: [
    { blockType: 'pageHeading' as const, size: 'short' as const },
    {
      blockType: 'photoAndText' as const,
      photo,
      photoSide: 'left' as const,
      heading: 'Our mission',
      text: 'Words.',
    },
  ],
})

const publishHome = (data: Record<string, unknown>) =>
  payload.updateGlobal({
    slug: 'home-page',
    data: { ...data, _status: 'published' },
    context: quiet,
  })

/** Why deleting item `id` was turned down, through the REST API as an editor would */
async function deleteThroughApi(id: number) {
  const res = await handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api/media/${id}`, {
      method: 'DELETE',
      headers: { Authorization: `JWT ${token}` },
    }),
  })
  const body = (await res.json()) as { errors?: { message: string }[] }
  return { status: res.status, message: body.errors?.[0]?.message }
}

const stillThere = async (id: number) =>
  Boolean(await payload.findByID({ collection: 'media', id, disableErrors: true }))

describe('where a Media item can be chosen', () => {
  it('is every photo and PDF field, found from the config, in blocks, arrays and tabs too', () => {
    const fields = mediaFields(payload.config)
    expect(fields).toEqual(
      expect.arrayContaining([
        'home-page.hero.photo',
        'home-page.whatToExpect.photo',
        'home-page.community.photos',
        'home-page.meta.image',
        'about-page.hero.photo',
        'about-page.services.photo',
        'about-page.beliefs.fullStatement',
        'about-page.constitution.file',
        'about-page.meta.image',
        'contact-page.hero.photo',
        'resources-page.hero.photo',
        'sermons-page.hero.photo',
        'pages.layout.pageHeading.photo',
        'pages.layout.photoAndText.photo',
        'pages.layout.photoRows.rows.photo',
        'pages.meta.image',
        'speakers.photo',
        'series.image',
        'bulletins.preview',
      ]),
    )
    // Not the Media folders' own list of what's in them, nor anything that isn't an upload field
    expect(fields.filter((field) => !field.startsWith('payload-'))).toHaveLength(fields.length)
  })
})

describe('deleting a Media item', () => {
  it('is turned away while the home page and a page in Pages use it, naming both', async () => {
    const photo = await addPhoto()
    await publishHome({ hero: { ...HOME_DEFAULTS.hero, photo: photo.id } })
    const missions = await payload.create({
      collection: 'pages',
      data: page('Missions', photo.id),
      context: quiet,
    })

    const message =
      'This photo is used in Home page > Top of the page > Photo; ' +
      'Pages > Missions > Content > Section 2: Photo and text > Photo. Choose another photo ' +
      'there, or remove it, before deleting this one. On a published page, publish the change.'
    await expect(payload.delete({ collection: 'media', id: photo.id })).rejects.toThrow(message)
    expect(await deleteThroughApi(photo.id)).toEqual({ status: 409, message })
    expect(await stillThere(photo.id)).toBe(true)

    // Once both have another photo, published, it goes
    const other = await addPhoto('Another photo')
    await publishHome({ hero: { ...HOME_DEFAULTS.hero, photo: other.id } })
    await payload.update({
      collection: 'pages',
      id: missions.id,
      data: page('Missions', other.id),
      context: quiet,
    })
    expect(await deleteThroughApi(photo.id)).toMatchObject({ status: 200 })
    expect(await stillThere(photo.id)).toBe(false)
  })

  it('goes at once when nothing uses it', async () => {
    const photo = await addPhoto()
    const pdf = await addPdf()
    expect(await usage(photo.id)).toEqual([])
    expect(await deleteThroughApi(photo.id)).toMatchObject({ status: 200 })
    await payload.delete({ collection: 'media', id: pdf.id })
    expect(await stillThere(pdf.id)).toBe(false)
  })

  it('counts drafts, and a published version a draft has dropped it from', async () => {
    const photo = await addPhoto()
    // Only in a page that was never published
    const draft = await payload.create({
      collection: 'pages',
      data: page('Youth', photo.id, 'draft'),
      draft: true,
      context: quiet,
    })
    expect(
      (await usage(photo.id)).map(({ where, published, draft }) => [where, published, draft]),
    ).toEqual([['Pages > Youth > Content > Section 2: Photo and text > Photo', false, true]])
    await expect(payload.delete({ collection: 'media', id: photo.id })).rejects.toThrow(
      'This photo is used in Pages > Youth > Content > Section 2: Photo and text > Photo (draft).',
    )
    await payload.delete({ collection: 'pages', id: draft.id, context: quiet })

    // On the published home page, but a draft since has none: publishing the draft frees it
    await publishHome({ community: { ...HOME_DEFAULTS.community, photos: [photo.id] } })
    await payload.updateGlobal({
      slug: 'home-page',
      data: { community: { ...HOME_DEFAULTS.community, photos: [] } },
      draft: true,
      context: quiet,
    })
    await expect(payload.delete({ collection: 'media', id: photo.id })).rejects.toThrow(
      'This photo is used in Home page > Our community > Photos (still published). Choose ' +
        'another photo there, or remove it, before deleting this one. On a published page, ' +
        'publish the change.',
    )
    await publishHome({ community: { ...HOME_DEFAULTS.community, photos: [] } })
    await payload.delete({ collection: 'media', id: photo.id })
    expect(await stillThere(photo.id)).toBe(false)
  })

  it('names a row by its own name, and a speaker by theirs; a PDF is a PDF', async () => {
    const photo = await addPhoto()
    const pdf = await addPdf()
    await payload.create({
      collection: 'speakers',
      data: { name: 'John Smith', slug: 'john-smith', photo: photo.id },
      context: quiet,
    })
    // A draft, where a row may have no heading yet
    await payload.create({
      collection: 'pages',
      draft: true,
      data: {
        title: 'Ministries',
        slug: 'ministries',
        _status: 'draft',
        layout: [
          { blockType: 'pageHeading', size: 'short' },
          {
            blockType: 'photoRows',
            rows: [
              { heading: 'Youth group', photo: photo.id },
              { heading: '', photo: photo.id },
            ],
          },
        ],
      },
      context: quiet,
    })
    await payload.updateGlobal({
      slug: 'about-page',
      data: { constitution: { label: 'Read it', file: pdf.id } },
      draft: true,
      context: quiet,
    })

    expect((await usage(photo.id)).map(({ where }) => where).sort()).toEqual([
      'Pages > Ministries > Content > Section 2: Photo rows > Row 2 > Photo',
      'Pages > Ministries > Content > Section 2: Photo rows > Youth group > Photo',
      'Speakers > John Smith > Photo',
    ])
    await expect(payload.delete({ collection: 'media', id: pdf.id })).rejects.toThrow(
      'This PDF is used in About page > Constitution > PDF (draft). Choose another PDF there, ' +
        'or remove it, before deleting this one.',
    )
  })

  it('names an About page service by the service it picked on the church’s calendar', async () => {
    const photo = await addPhoto()
    // The second row picked Morning Worship, and still has the name it had before the calendar
    const services = ABOUT_DEFAULTS.services.map((row, i) =>
      i === 1 ? { ...row, name: 'Sunday Morning Worship', photo: photo.id } : row,
    )
    const draft = (data: Record<string, unknown>) =>
      payload.updateGlobal({ slug: 'about-page', data, draft: true, context: quiet })
    await draft({ services })
    try {
      expect((await usage(photo.id)).map(({ where }) => where)).toEqual([
        'About page > Services > Morning Worship > Photo',
      ])
    } finally {
      await draft({ services: ABOUT_DEFAULTS.services })
    }
  })

  it('isn’t held up by the bulletin whose preview it is, which the website makes again', async () => {
    const preview = await addPhoto('The first page of the bulletin for December 13, 2026')
    const pdf = Buffer.from(samplePdf({ heading: 'Sunday, December 13, 2026' }))
    const bulletin = await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue('2026-12-13'), source: 'uploaded', preview: preview.id },
      file: { data: pdf, mimetype: 'application/pdf', name: 'bulletin.pdf', size: pdf.length },
      context: quiet,
    })
    expect(await usage(preview.id)).toEqual([
      expect.objectContaining({
        where: `Bulletins > ${bulletin.title} > Preview`,
        href: `/admin/collections/bulletins/${bulletin.id}`,
        remade: true,
      }),
    ])
    await payload.delete({ collection: 'media', id: preview.id })
    expect(await stillThere(preview.id)).toBe(false)
  })

  it('names four places at most', () => {
    const places = Array.from({ length: 6 }, (_, i) => ({
      where: `Pages > Page ${i + 1} > Content > Section 1: Page heading > Photo`,
      href: `/admin/collections/pages/${i + 1}`,
      published: true,
      draft: true,
      remade: false,
      hasDrafts: true,
    }))
    expect(stillUsedMessage(places, 'photo')).toBe(
      'This photo is used in Pages > Page 1 > Content > Section 1: Page heading > Photo; ' +
        'Pages > Page 2 > Content > Section 1: Page heading > Photo; ' +
        'Pages > Page 3 > Content > Section 1: Page heading > Photo; ' +
        'Pages > Page 4 > Content > Section 1: Page heading > Photo; and 2 other places. ' +
        'Choose another photo there, or remove it, before deleting this one. On a published ' +
        'page, publish the change.',
    )
    // Without drafts, nothing to publish
    expect(
      stillUsedMessage(
        [{ ...places[0], where: 'Speakers > Ann > Photo', hasDrafts: false }],
        'photo',
      ),
    ).toBe(
      'This photo is used in Speakers > Ann > Photo. Choose another photo there, or remove it, ' +
        'before deleting this one.',
    )
  })
})

describe('an item’s sidebar', () => {
  const render = async (id: number | undefined, mimeType = 'image/png') =>
    renderToStaticMarkup(
      (await UsedIn({
        id,
        req: await reqOf(),
        data: { mimeType },
      } as unknown as Parameters<typeof UsedIn>[0]))!,
    )

  it('lists where it’s used, each linked, and what to do before deleting it', async () => {
    const photo = await addPhoto()
    await publishHome({ hero: { ...HOME_DEFAULTS.hero, photo: photo.id } })
    const html = await render(photo.id)
    // A heading under the page's h1 (the item's name), for screen readers' heading navigation
    expect(html).toContain('<h2 class="used-in__heading">Used in</h2>')
    expect(html).toContain(
      '<a href="/admin/globals/home-page">Home page &gt; Top of the page &gt; Photo</a>',
    )
    expect(html).toContain(
      'Choose another photo there, or remove it, before deleting this one. On a published page, ' +
        'publish the change.',
    )
  })

  it('says when nothing uses it, and shows nothing before it’s saved', async () => {
    const photo = await addPhoto()
    const html = await render(photo.id)
    expect(html).toContain('Nowhere: nothing has it chosen.')
    expect(html).not.toContain('before deleting')
    expect(await UsedIn({ id: undefined } as unknown as Parameters<typeof UsedIn>[0])).toBeNull()
  })
})
