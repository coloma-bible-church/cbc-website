// @vitest-environment node
import { handleEndpoints, type Endpoint, type Payload, type PayloadRequest } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { Sermon } from '@/payload-types'
import { onlyAudioClientUploads } from '@/plugins'
import { storedFileURL } from '@/sermons/urls'
import { startTestPayload } from '../helpers/testPayload'

// Recordings stored in Azure, as on the live site. The storage plugins read their settings when
// the config loads, so they're set before anything is imported.
const { ACCOUNT } = vi.hoisted(() => {
  // A made-up account on a domain that can't exist, so nothing here reaches Azure. Signing a
  // link only needs the key, and happens here.
  const ACCOUNT = 'https://devtest.blob.example.invalid'
  process.env.AZURE_AUDIO_CONNECTION_STRING = [
    'DefaultEndpointsProtocol=https',
    'AccountName=devtest',
    `AccountKey=${Buffer.alloc(64, 7).toString('base64')}`,
    `BlobEndpoint=${ACCOUNT}`,
  ].join(';')
  // With a trailing slash, as .env.example once had it
  process.env.AZURE_AUDIO_ACCOUNT_BASEURL = `${ACCOUNT}/`
  delete process.env.AZURE_AUDIO_CONTAINER_NAME
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
  return { ACCOUNT }
})

const SITE = 'http://localhost'
// The folder a browser upload gets in the container, ahead of the file's name
const FOLDER = '6f1c2a40-1b2c-4d5e-8f90-123456789abc'
const CONTAINER = `${ACCOUNT}/sermons/${FOLDER}`

let payload: Payload
let stop: () => Promise<void>
// Hooks would otherwise ask Next.js to revalidate pages
const context = { disableRevalidate: true }
let token: string
const audio: Record<'hash' | 'percent' | 'draft', number> = { hash: 0, percent: 0, draft: 0 }
// What each recording's address is made from
const publicIds: Record<keyof typeof audio, string> = {
  hash: globalThis.crypto.randomUUID(),
  percent: globalThis.crypto.randomUUID(),
  draft: globalThis.crypto.randomUUID(),
}
const slugs: Record<'hash' | 'percent', string> = { hash: '', percent: '' }

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('sermonAudio'))

  // Straight into the database, where a browser upload leaves it: a real upload would go to Azure
  const now = new Date().toISOString()
  const recording = async (filename: string, publicId: string, mimeType = 'audio/mpeg') =>
    (
      await payload.db.create({
        collection: 'sermon-audio',
        data: {
          filename,
          publicId,
          _objectKey: FOLDER,
          filesize: 1000,
          mimeType,
          duration: 60,
          createdAt: now,
          updatedAt: now,
        },
      })
    ).id as number
  audio.hash = await recording('Sermon #3.mp3', publicIds.hash)
  audio.percent = await recording('100% Grace.m4a', publicIds.percent, 'audio/mp4')
  audio.draft = await recording('draft.mp3', publicIds.draft)

  // The slug is made from the date and title unless generateSlug is off
  const sermon = async (title: string, data: Partial<Sermon>, draft = false) =>
    payload.create({
      collection: 'sermons',
      data: { title, date: '2024-01-07T16:00:00Z', slug: '', ...data },
      draft,
      context,
    })
  slugs.hash = (await sermon('Grace', { audio: audio.hash, _status: 'published' })).slug!
  // A slug someone typed, which a download's name mustn't carry as it is. The evening sermon:
  // the morning service has one.
  slugs.percent = (
    await sermon('Truth', {
      audio: audio.percent,
      service: 'evening',
      _status: 'published',
      slug: 'grace "and" truth—1',
      generateSlug: false,
    })
  ).slug!
  await sermon('Draft', { audio: audio.draft, _status: 'draft' }, true)

  const password = 'test-password-1'
  await payload.create({
    collection: 'users',
    data: { email: 'editor@example.test', name: 'Ed Editor', password },
  })
  ;({ token } = (await payload.login({
    collection: 'users',
    data: { email: 'editor@example.test', password },
  })) as { token: string })
})

afterAll(async () => {
  await stop?.()
})

// Payload's REST API, signed in when given a token
const api = (path: string, init: RequestInit = {}, as?: string) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`${SITE}${path}`, {
      ...init,
      headers: as ? { Authorization: `JWT ${as}` } : {},
    }),
  })

describe('recordings in Azure', () => {
  const request = (file: string, query = '') =>
    [
      new Request(`${SITE}/sermons/audio/${file}${query}`),
      { params: Promise.resolve({ file }) },
    ] as const

  it('have URLs built from the account URL without its trailing slash', async () => {
    const doc = await payload.findByID({ collection: 'sermon-audio', id: audio.hash })
    // As the storage plugin builds it, with the bare name
    expect(doc.url).toBe(`${CONTAINER}/Sermon #3.mp3`)
    expect(storedFileURL(doc.url)).toBe(`${CONTAINER}/Sermon%20%233.mp3`)
  })

  it('are played from the container, their names encoded', async () => {
    const { GET, HEAD } = await import('@/app/(frontend)/sermons/audio/[file]/route')
    for (const handler of [GET, HEAD]) {
      const res = await handler(...request(`${publicIds.hash}.mp3`))
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe(`${CONTAINER}/Sermon%20%233.mp3`)
      expect(res.headers.get('cache-control')).toBe('public, max-age=3600')
    }
    const res = await GET(...request(`${publicIds.percent}.m4a`))
    expect(res.headers.get('location')).toBe(`${CONTAINER}/100%25%20Grace.m4a`)
  })

  it('download through a short-lived link that has Azure send them as attachments', async () => {
    const { GET, HEAD } = await import('@/app/(frontend)/sermons/audio/[file]/route')
    const cases = [
      [`${publicIds.hash}.mp3`, 'Sermon%20%233.mp3', `${slugs.hash}.mp3`],
      [`${publicIds.percent}.m4a`, '100%25%20Grace.m4a', 'grace-and-truth-1.m4a'],
    ]
    expect(slugs.hash).toMatch(/^[\w-]+$/)

    for (const handler of [GET, HEAD]) {
      for (const [file, stored, saveAs] of cases) {
        const before = Date.now()
        const res = await handler(...request(file, '?download'))
        expect(res.status, file).toBe(302)
        // A fresh link each time, kept by no cache
        expect(res.headers.get('cache-control')).toBe('private, no-store')

        const link = new URL(res.headers.get('location')!)
        expect(`${link.origin}${link.pathname}`).toBe(`${CONTAINER}/${stored}`)
        const sas = Object.fromEntries(link.searchParams)
        expect(sas).toMatchObject({
          // Reading this one file, over https
          sp: 'r',
          sr: 'b',
          spr: 'https',
          rscd: `attachment; filename="${saveAs}"`,
          sig: expect.any(String),
        })
        // For 15 minutes (Azure's expiry is to the second)
        const expires = Date.parse(sas.se)
        expect(expires).toBeGreaterThan(before + 14 * 60_000)
        expect(expires).toBeLessThanOrEqual(Date.now() + 15 * 60_000)
      }
    }

    // Only published sermons' recordings, as for playing
    expect((await GET(...request(`${publicIds.draft}.mp3`, '?download'))).status).toBe(404)
  })

  it('are served as the cleaned-up copy, at the address they always had', async () => {
    const { GET } = await import('@/app/(frontend)/sermons/audio/[file]/route')
    const copy = `cleaned/${globalThis.crypto.randomUUID()}.mp3`
    const set = (data: Record<string, unknown>) =>
      payload.db.updateOne({ collection: 'sermon-audio', id: audio.percent, data })
    await set({ cleaned: { file: copy, filesize: 900, duration: 50 } })
    try {
      const container = `${ACCOUNT}/sermons`
      // The M4A's own address, as subscribers' apps and old links have it, and the MP3's
      for (const extension of ['m4a', 'mp3']) {
        const file = `${publicIds.percent}.${extension}`
        const played = await GET(...request(file))
        expect(played.headers.get('location'), extension).toBe(`${container}/${copy}`)
        const saved = await GET(...request(file, '?download'))
        const link = new URL(saved.headers.get('location')!)
        expect(`${link.origin}${link.pathname}`).toBe(`${container}/${copy}`)
        expect(link.searchParams.get('rscd')).toBe('attachment; filename="grace-and-truth-1.mp3"')
      }
      // Until an editor chooses the original
      await set({ sound: { useOriginal: true } })
      const res = await GET(...request(`${publicIds.percent}.mp3`))
      expect(res.headers.get('location')).toBe(`${CONTAINER}/100%25%20Grace.m4a`)
    } finally {
      await set({
        cleaned: { file: null, filesize: null, duration: null },
        sound: { useOriginal: false },
      })
    }
  })

  it('aren’t served to visitors through Payload’s file route, which isn’t needed', async () => {
    // Turned away before anything asks Azure for the file
    const res = await api(`/api/sermon-audio/file/${encodeURIComponent('Sermon #3.mp3')}`)
    expect(res.status).toBe(403)
    expect((await api('/api/sermon-audio')).status).toBe(403)
  })
})

describe('what a save finds out by itself', () => {
  // Otherwise the page that saved it warns that another user has changed it since
  it('leaves the date the save answered with', async () => {
    // About 26 ms of silence each (MPEG 1 Layer III, 128 kbps, 44.1 kHz, mono)
    const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc0]), Buffer.alloc(413)])
    const recording = Buffer.concat(Array<Buffer>(383).fill(frame))
    vi.spyOn(globalThis, 'fetch').mockImplementation(async () => {
      // So that a later date would be another one
      await new Promise((resolve) => setTimeout(resolve, 20))
      return new Response(new Uint8Array(recording))
    })
    try {
      const speaker = await payload.create({
        collection: 'speakers',
        data: { name: 'Sam Speaker' },
        draft: true,
        context,
      })
      await payload.db.updateOne({
        collection: 'sermon-audio',
        id: audio.draft,
        data: { speakerConfirmed: { speaker: speaker.id }, filesize: recording.length },
      })
      // A new file, whose length is read, and which may be another voice's
      const saved = await payload.update({
        collection: 'sermon-audio',
        id: audio.draft,
        data: { filename: 'better.mp3' },
        depth: 0,
        context,
      })
      expect(saved).toMatchObject({ duration: 10, speakerConfirmed: { speaker: null } })
      const doc = await payload.findByID({
        collection: 'sermon-audio',
        id: audio.draft,
        depth: 0,
      })
      expect(doc).toMatchObject({ duration: 10, speakerConfirmed: { speaker: null } })
      expect(doc.updatedAt).toBe(saved.updatedAt)
    } finally {
      vi.restoreAllMocks()
    }
  })
})

describe('signing browser uploads', () => {
  const sign = (body: object, as?: string) =>
    api(
      '/api/storage-azure-generate-signed-url',
      { method: 'POST', body: JSON.stringify(body) },
      as,
    )
  const recording = (file: { filename?: string; mimeType?: string }) => ({
    collectionSlug: 'sermon-audio',
    ...file,
  })

  it('refuses anything but an MP3 or M4A recording', async () => {
    for (const file of [
      { filename: 'notes.pdf', mimeType: 'application/pdf' },
      { filename: 'sermon.wav', mimeType: 'audio/wav' },
      { filename: 'sermon.mp3', mimeType: 'application/pdf' },
      { filename: 'sermon.mp3.pdf', mimeType: 'audio/mpeg' },
      { filename: 'sermon.mp3' },
      { mimeType: 'audio/mpeg' },
    ]) {
      const res = await sign(recording(file), token)
      expect(res.status, JSON.stringify(file)).toBe(400)
      expect(await res.json()).toEqual({
        errors: [expect.objectContaining({ message: 'Upload an MP3 or M4A recording.' })],
      })
    }
  })

  it('signs an upload of one for someone signed in', async () => {
    for (const file of [
      { filename: 'Sermon #4.mp3', mimeType: 'audio/mpeg' },
      { filename: '2024-01-07 AM.M4A', mimeType: 'audio/x-m4a' },
    ]) {
      const res = await sign(recording(file), token)
      expect(res.status, file.filename).toBe(200)
      // The plugin's own handler, which read the same request
      const { filename, url } = await res.json()
      expect(filename).toBe(file.filename)
      const link = new URL(url)
      expect(link.origin).toBe(ACCOUNT)
      expect(decodeURIComponent(link.pathname).split('/')).toEqual([
        '',
        'sermons',
        expect.stringMatching(/^[\w-]+$/),
        file.filename,
      ])
      // Permission to create that one file
      expect(link.searchParams.get('sp')).toBe('c')
    }

    const anonymous = await sign(recording({ filename: 'a.mp3', mimeType: 'audio/mpeg' }))
    expect(anonymous.status).toBe(403)
  })

  it('leaves other collections’ uploads to the plugin', async () => {
    const handler = vi.fn(async (req: PayloadRequest) => Response.json(await req.json!()))
    const endpoint: Endpoint = {
      path: '/storage-azure-generate-signed-url-1',
      method: 'post',
      handler,
    }
    const other: Endpoint = { path: '/other', method: 'post', handler: vi.fn() }
    const config = await onlyAudioClientUploads({ endpoints: [endpoint, other] } as never)
    expect(config.endpoints?.[1]).toBe(other)

    const body = { collectionSlug: 'media', filename: 'photo.jpg', mimeType: 'image/jpeg' }
    const req = { json: async () => body } as unknown as PayloadRequest
    const res = await config.endpoints![0].handler(req)
    expect(handler).toHaveBeenCalledWith(req)
    expect(await res.json()).toEqual(body)
  })
})
