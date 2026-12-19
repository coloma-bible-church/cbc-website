// @vitest-environment node
import { mkdtempSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { snapshotBulletin, SNAPSHOT_CRON } from '@/bulletins/snapshot'
import { lastSnapshotSunday, sundayValue } from '@/bulletins/sunday'
import { GoogleStatus } from '@/collections/Bulletins/GoogleStatus'
import type { Bulletin, User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache to refresh
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Made-up values, easy to spot anywhere they mustn't be
const GOOGLE = {
  IDENTITY_ENDPOINT: 'http://identity.local/msi/token',
  IDENTITY_HEADER: 'identity-header-value',
  GOOGLE_AUDIENCE: 'api://00000000-test-audience',
  GOOGLE_WORKLOAD_PROVIDER:
    'projects/123456/locations/global/workloadIdentityPools/azure/providers/church-tenant',
  GOOGLE_SERVICE_ACCOUNT: 'site-reader@test-project.iam.gserviceaccount.com',
  GOOGLE_BULLETIN_DOC: 'doc-id-0123456789abcdef',
}

// The smallest PDF Payload takes: a header, a cross-reference table and an end
const PDF = Buffer.from(
  [
    '%PDF-1.4',
    '1 0 obj << /Type /Catalog /Pages 2 0 R >> endobj',
    '2 0 obj << /Type /Pages /Kids [] /Count 0 >> endobj',
    'xref',
    '0 3',
    '0000000000 65535 f ',
    '0000000009 00000 n ',
    '0000000058 00000 n ',
    'trailer << /Size 3 /Root 1 0 R >>',
    'startxref',
    '109',
    '%%EOF',
    '',
  ].join('\n'),
)
const pdfFile = (name: string) => ({
  data: PDF,
  mimetype: 'application/pdf',
  name,
  size: PDF.length,
})

// Sunday, December 13, 2026 at 11:00 AM in Coloma: inside the snapshot's time
const SUNDAY = '2026-12-13'
const DURING = new Date('2026-12-13T16:00:00Z')

let payload: Payload
let stop: () => Promise<void>
let editor: User
let noRole: User
let staticDir: string | undefined
let tempDir: string
const tokens: Record<'admin' | 'editor' | 'noRole', string> = { admin: '', editor: '', noRole: '' }

// Google, as the website sees it: sign-in works, and the Doc exports as `exported` says
let exported: () => Response = () =>
  new Response(PDF, { headers: { 'Content-Type': 'application/pdf' } })
const google = vi.fn<typeof fetch>(async (input) => {
  const url = String(input)
  if (url.startsWith(GOOGLE.IDENTITY_ENDPOINT)) {
    return Response.json({ access_token: 'azure', expires_on: String(Date.now() / 1000 + 3600) })
  }
  if (url === 'https://sts.googleapis.com/v1/token') {
    return Response.json({ access_token: 'ya29.federated' })
  }
  if (url.startsWith('https://iamcredentials.googleapis.com/')) {
    return Response.json({
      accessToken: 'ya29.google',
      expireTime: new Date(Date.now() + 3600_000).toISOString(),
    })
  }
  if (url.startsWith('https://www.googleapis.com/drive/v3/files/') && url.includes('/export?')) {
    return exported()
  }
  if (url.startsWith('https://www.googleapis.com/calendar/')) {
    return Response.json({ summary: 'Church events', items: [] })
  }
  return new Response('Not found', { status: 404 })
})
const googleCalls = () => google.mock.calls.map(([url]) => String(url))

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('bulletins'))
  // Uploaded PDFs go to a folder of the test's own, not the project's public/bulletins
  const upload = payload.collections.bulletins.config.upload
  staticDir = upload.staticDir
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-bulletins-'))
  upload.staticDir = tempDir

  const password = 'bulletins-test-password'
  // The first account is an admin; the others have the roles given
  const account = async (email: string, name: string, roles?: User['roles']) => {
    let user = await payload.create({ collection: 'users', data: { email, name, password } })
    if (roles) user = await payload.update({ collection: 'users', id: user.id, data: { roles } })
    const { token } = await payload.login({ collection: 'users', data: { email, password } })
    return { user, token: token! }
  }
  tokens.admin = (await account('admin@example.test', 'Ada Admin')).token
  // Bulletins are the Office role's
  ;({ user: editor, token: tokens.editor } = await account('editor@example.test', 'Ed Editor', [
    'office',
  ]))
  ;({ user: noRole, token: tokens.noRole } = await account(
    'former@example.test',
    'Fred Former',
    [],
  ))
})

afterAll(async () => {
  if (payload) payload.collections.bulletins.config.upload.staticDir = staticDir
  await stop?.()
  if (tempDir) rmSync(tempDir, { recursive: true, force: true })
})

beforeEach(async () => {
  vi.stubGlobal('fetch', google)
  // Each test starts with no bulletins
  await payload.db.deleteMany({ collection: 'bulletins', where: {} })
})

afterEach(() => {
  google.mockClear()
  exported = () => new Response(PDF, { headers: { 'Content-Type': 'application/pdf' } })
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
  vi.useRealTimers()
})

const withGoogle = () => {
  for (const [name, value] of Object.entries(GOOGLE)) vi.stubEnv(name, value)
}

const bulletins = async () =>
  (await payload.find({ collection: 'bulletins', depth: 0, sort: '-sunday' })).docs as Bulletin[]

// Payload's REST API, as the admin calls it; null is someone not signed in
type Caller = keyof typeof tokens | null
const api = (path: string, init: RequestInit = {}, as: Caller = null) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api${path}`, {
      ...init,
      headers: {
        ...init.headers,
        ...(as ? { Authorization: `JWT ${tokens[as]}` } : {}),
      },
    }),
  })

// An upload from the admin's form: the file, with the other fields as JSON beside it
const upload = (data: Record<string, unknown>, name = 'Bulletin 12-13 FINAL.pdf') => {
  const form = new FormData()
  form.append('file', new Blob([PDF], { type: 'application/pdf' }), name)
  form.append('_payload', JSON.stringify(data))
  return form
}

describe('a bulletin', () => {
  it('stores its Sunday as noon in Coloma, titled and named by the date', async () => {
    const doc = await payload.create({
      collection: 'bulletins',
      // As the admin's date picker sends it: noon UTC of the day picked. Payload fills in the
      // source's default.
      data: { sunday: '2026-12-13T12:00:00.000Z' } as Pick<Bulletin, 'sunday' | 'source'>,
      file: pdfFile('whatever it was called.pdf'),
    })
    expect(doc).toMatchObject({
      sunday: '2026-12-13T17:00:00.000Z',
      title: 'Sunday, December 13, 2026',
      source: 'uploaded',
      mimeType: 'application/pdf',
    })
    expect(doc.filename).toMatch(/^2026-12-13-bulletin(-\d+)?\.pdf$/)
    expect(doc.url).toBe(`/api/bulletins/file/${doc.filename}`)
  })

  it('must be for a Sunday', async () => {
    await expect(
      payload.create({
        collection: 'bulletins',
        data: { sunday: '2026-12-12T12:00:00.000Z', source: 'uploaded' },
        file: pdfFile('saturday.pdf'),
      }),
    ).rejects.toThrow('Sunday')
    expect(await bulletins()).toEqual([])
  })

  it('is the only one for its Sunday', async () => {
    await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue(SUNDAY), source: 'uploaded' },
      file: pdfFile('first.pdf'),
    })
    const second = await payload
      .create({
        collection: 'bulletins',
        data: { sunday: '2026-12-13T12:00:00.000Z', source: 'uploaded' },
        file: pdfFile('second.pdf'),
      })
      .catch((err: unknown) => err)
    expect(second).toBeInstanceOf(Error)
    expect(JSON.stringify((second as { data?: unknown }).data)).toContain(
      'There’s already a bulletin for Sunday, December 13, 2026',
    )
    expect(await bulletins()).toHaveLength(1)
  })

  it('takes only PDFs', async () => {
    const png = Buffer.from(
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
      'base64',
    )
    await expect(
      payload.create({
        collection: 'bulletins',
        data: { sunday: sundayValue(SUNDAY), source: 'uploaded' },
        file: { data: png, mimetype: 'image/png', name: 'photo.png', size: png.length },
      }),
    ).rejects.toThrow()
  })

  it('is an editor’s upload whatever the form says, and only the Office role and admins upload', async () => {
    const res = await api(
      '/bulletins',
      { method: 'POST', body: upload({ sunday: '2026-12-20T12:00:00.000Z', source: 'snapshot' }) },
      'editor',
    )
    expect(res.status).toBe(201)
    const { doc } = (await res.json()) as { doc: Bulletin }
    expect(doc).toMatchObject({ title: 'Sunday, December 20, 2026', source: 'uploaded' })
    expect(doc.filename).toMatch(/^2026-12-20-bulletin(-\d+)?\.pdf$/)

    // Only an admin may add a Sunday restored from version history (the one-time backfill)
    const restored = await api(
      '/bulletins',
      { method: 'POST', body: upload({ sunday: '2027-01-03T12:00:00.000Z', source: 'history' }) },
      'admin',
    )
    expect(restored.status).toBe(201)
    expect(((await restored.json()) as { doc: Bulletin }).doc.source).toBe('history')
    const notAdmin = await api(
      '/bulletins',
      { method: 'POST', body: upload({ sunday: '2027-01-10T12:00:00.000Z', source: 'history' }) },
      'editor',
    )
    expect(((await notAdmin.json()) as { doc: Bulletin }).doc.source).toBe('uploaded')

    for (const caller of [null, 'noRole'] as const) {
      const turnedAway = await api(
        '/bulletins',
        { method: 'POST', body: upload({ sunday: '2026-12-27T12:00:00.000Z' }) },
        caller,
      )
      expect(turnedAway.status).toBe(403)
    }
  })

  it('becomes an editor’s upload when an editor replaces a snapshot’s PDF', async () => {
    const snapshot = await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue(SUNDAY), source: 'snapshot' },
      file: pdfFile('2026-12-13-bulletin.pdf'),
    })
    // Changing anything else keeps it a snapshot
    await payload.update({
      collection: 'bulletins',
      id: snapshot.id,
      data: { sunday: '2026-12-13T12:00:00.000Z', source: 'uploaded' },
      overrideAccess: false,
      user: editor,
      req: { payloadAPI: 'REST' },
    })
    expect((await bulletins())[0]).toMatchObject({ source: 'snapshot' })

    const res = await api(
      `/bulletins/${snapshot.id}`,
      { method: 'PATCH', body: upload({}, 'fixed.pdf') },
      'editor',
    )
    expect(res.status).toBe(200)
    const [doc] = await bulletins()
    expect(doc).toMatchObject({ source: 'uploaded', title: 'Sunday, December 13, 2026' })
    expect(doc.filename).toMatch(/^2026-12-13-bulletin(-\d+)?\.pdf$/)
  })

  it('can be read by anyone', async () => {
    await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue(SUNDAY), source: 'uploaded' },
      file: pdfFile('bulletin.pdf'),
    })
    const res = await api('/bulletins?limit=0')
    expect(res.status).toBe(200)
    const body = (await res.json()) as { docs: Bulletin[]; limit: number }
    expect(body.docs).toHaveLength(1)
    // Capped, like the other public collections
    expect(body.limit).toBe(10)
  })
})

describe('the Sunday snapshot', () => {
  it('does nothing outside Sunday 10:30 to noon, without calling Google', async () => {
    withGoogle()
    for (const at of [
      '2026-12-13T15:29:00Z', // 10:29 AM
      '2026-12-13T17:00:00Z', // noon
      '2026-12-12T16:00:00Z', // Saturday
    ]) {
      expect(await snapshotBulletin(payload, new Date(at))).toBe('not-time')
    }
    expect(google).not.toHaveBeenCalled()
    expect(await bulletins()).toEqual([])
  })

  it('skips quietly where Google isn’t set up', async () => {
    const error = vi.spyOn(payload.logger, 'error')
    expect(await snapshotBulletin(payload, DURING)).toBe('not-configured')
    expect(google).not.toHaveBeenCalled()
    expect(error).not.toHaveBeenCalled()
  })

  it('saves the Doc as this Sunday’s PDF, once', async () => {
    withGoogle()
    const info = vi.spyOn(payload.logger, 'info')
    expect(await snapshotBulletin(payload, DURING)).toBe('saved')
    expect(googleCalls().filter((url) => url.includes('/export?'))).toEqual([
      `https://www.googleapis.com/drive/v3/files/${GOOGLE.GOOGLE_BULLETIN_DOC}/export?mimeType=application%2Fpdf`,
    ])
    const [doc] = await bulletins()
    expect(doc).toMatchObject({
      sunday: '2026-12-13T17:00:00.000Z',
      title: 'Sunday, December 13, 2026',
      source: 'snapshot',
      filesize: PDF.length,
    })
    expect(doc.filename).toMatch(/^2026-12-13-bulletin(-\d+)?\.pdf$/)
    expect(info).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: 'Saved the bulletin for Sunday, December 13, 2026 from the Google Doc',
      }),
    )

    // Every later run that morning finds it, and leaves Google alone
    google.mockClear()
    expect(await snapshotBulletin(payload, new Date('2026-12-13T16:30:00Z'))).toBe('already-saved')
    expect(google).not.toHaveBeenCalled()
    expect(await bulletins()).toHaveLength(1)
  })

  it('leaves alone a Sunday an editor uploaded already', async () => {
    withGoogle()
    await payload.create({
      collection: 'bulletins',
      data: { sunday: '2026-12-13T12:00:00.000Z', source: 'uploaded' },
      file: pdfFile('early.pdf'),
    })
    expect(await snapshotBulletin(payload, DURING)).toBe('already-saved')
    expect(google).not.toHaveBeenCalled()
    expect((await bulletins())[0]).toMatchObject({ source: 'uploaded' })
  })

  it('logs a failure without the Doc’s id, and saves nothing, so the next run tries again', async () => {
    withGoogle()
    exported = () =>
      Response.json(
        {
          error: {
            code: 404,
            message: `File not found: ${GOOGLE.GOOGLE_BULLETIN_DOC}.`,
            status: 'NOT_FOUND',
          },
        },
        { status: 404 },
      )
    const error = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    expect(await snapshotBulletin(payload, DURING)).toBe('failed')
    expect(await bulletins()).toEqual([])
    expect(error).toHaveBeenCalledTimes(1)
    const logged = JSON.stringify(error.mock.calls[0])
    expect(logged).toContain('Couldn’t save the bulletin for Sunday, December 13, 2026')
    expect(logged).toContain('HTTP 404 NOT_FOUND - File not found: <bulletin Doc>.')
    expect(logged).not.toContain(GOOGLE.GOOGLE_BULLETIN_DOC)
    expect(logged).not.toContain('ya29')

    exported = () => new Response(PDF, { headers: { 'Content-Type': 'application/pdf' } })
    expect(await snapshotBulletin(payload, new Date('2026-12-13T16:05:00Z'))).toBe('saved')
  })

  it('runs as a Payload job, and the activity log says so', async () => {
    withGoogle()
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(DURING)
    await payload.jobs.queue({ task: 'snapshotBulletin', input: {} })
    await payload.jobs.run()
    const [doc] = await bulletins()
    expect(doc).toMatchObject({ source: 'snapshot' })
    const { docs } = await payload.find({
      collection: 'activity',
      // By item type too: a sign-in's entry carries its user's id, which can equal the bulletin's
      where: { itemType: { equals: 'bulletins' }, docId: { equals: String(doc.id) } },
      depth: 0,
      limit: 0,
    })
    // Among them, not first: SQLite reuses a deleted bulletin's id, so an earlier test's entries
    // can share it, and they're dated today while this one is dated on the faked Sunday
    expect(docs).toContainEqual(
      expect.objectContaining({ action: 'created', who: 'the Sunday bulletin snapshot' }),
    )
  })

  it('is queued by each call to the jobs endpoint, by its cron', async () => {
    const task = payload.config.jobs.tasks?.find(({ slug }) => slug === 'snapshotBulletin')
    expect(task?.schedule).toEqual([
      { cron: SNAPSHOT_CRON, queue: 'default', hooks: { beforeSchedule: expect.any(Function) } },
    ])
    // A job of its own is waiting, and only one however often the endpoint is called
    for (let i = 0; i < 2; i++) await payload.jobs.handleSchedules()
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: 'snapshotBulletin' }, completedAt: { exists: false } },
      depth: 0,
    })
    expect(docs).toHaveLength(1)
    expect(docs[0].meta).toEqual({ scheduled: true })
    // On a Sunday, by the server's own clock, between 10:00 and 16:55
    const waitUntil = new Date(docs[0].waitUntil!)
    expect(waitUntil.getDay()).toBe(0)
    expect(waitUntil.getHours()).toBeGreaterThanOrEqual(10)
    expect(waitUntil.getHours()).toBeLessThanOrEqual(16)
    expect(waitUntil.getMinutes() % 5).toBe(0)
  })

  it('isn’t held up for good by a run a restart cut off', async () => {
    await payload.db.deleteMany({ collection: 'payload-jobs', where: {} })
    // Claimed an hour ago, and never finished
    const stuck = await payload.create({
      collection: 'payload-jobs',
      data: {
        taskSlug: 'snapshotBulletin',
        queue: 'default',
        processing: true,
        meta: { scheduled: true },
      },
    })
    await payload.db.updateOne({
      collection: 'payload-jobs',
      id: stuck.id,
      data: { updatedAt: new Date(Date.now() - 3600_000).toISOString() },
    })
    await payload.jobs.handleSchedules()
    const { docs } = await payload.find({
      collection: 'payload-jobs',
      where: { taskSlug: { equals: 'snapshotBulletin' } },
      depth: 0,
    })
    // Only the new one is left (SQLite may give it the old one's id)
    expect(docs).toHaveLength(1)
    expect(docs[0]).toMatchObject({ processing: false, meta: { scheduled: true } })
  })
})

describe('GET /api/google-status', () => {
  it('is only for accounts with the Office or Admin role', async () => {
    expect((await api('/google-status')).status).toBe(401)
    expect((await api('/google-status', {}, 'noRole')).status).toBe(403)
  })

  it('says Google isn’t set up here, without asking Google', async () => {
    const res = await api('/google-status', {}, 'editor')
    expect(res.status).toBe(200)
    const status = (await res.json()) as { configured: boolean; signIn: { state: string } }
    expect(status).toMatchObject({ configured: false, signIn: { state: 'not-set-up' } })
    expect(google).not.toHaveBeenCalled()
  })
})

describe('above the list of bulletins', () => {
  const panel = async (user: User) => {
    const element = await GoogleStatus({ payload, user: { ...user, collection: 'users' } })
    return element ? renderToStaticMarkup(element) : null
  }

  it('tells editors last Sunday is missing, and that Google isn’t set up here', async () => {
    const html = (await panel(editor))!
    expect(html).toContain('There’s no bulletin for Sunday,')
    expect(html).toContain('File &gt; Download &gt; PDF Document')
    expect(html).toContain('Google isn’t set up on this copy of the website')
    expect(html).toContain('google-status--problem')
    expect(google).not.toHaveBeenCalled()

    await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue(lastSnapshotSunday(new Date())), source: 'uploaded' },
      file: pdfFile('last-sunday.pdf'),
    })
    expect(await panel(editor)).not.toContain('There’s no bulletin')
  })

  it('shows nothing to an account without a role', async () => {
    expect(await panel(noRole)).toBeNull()
  })

  it('shows the calendar’s check on a staging site that reads it with an API key', async () => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
    vi.stubEnv('GOOGLE_CALENDAR_ID', 'calendar-id-test@group.calendar.google.com')
    vi.stubEnv('GOOGLE_CALENDAR_API_KEY', 'AIzaTestOnly-calendar-key-0000')
    // Past the few minutes an earlier test's check is kept
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(Date.now() + 10 * 60_000)
    try {
      const html = (await panel(editor))!
      expect(html).toContain('<strong>Calendar:</strong> Reads “Church events” with an API key')
      expect(html).toContain('Google is switched off on the staging site')
      expect(html).not.toContain('Bulletin Doc:')
      expect(html).not.toContain('AIzaTestOnly')
    } finally {
      vi.useRealTimers()
      vi.unstubAllEnvs()
    }
  })
})

describe('the Bulletins page', () => {
  it('shows the newest on its own, then the earlier ones 12 to a page, so every full page fills its grid', async () => {
    // 14 Sundays, the newest first
    const sundays = Array.from({ length: 14 }, (_, i) =>
      new Date(Date.UTC(2026, 11, 13) - i * 7 * 86_400_000).toISOString().slice(0, 10),
    )
    for (const day of sundays) {
      await payload.create({
        collection: 'bulletins',
        data: { sunday: sundayValue(day) } as Pick<Bulletin, 'sunday' | 'source'>,
        file: pdfFile(`${day}.pdf`),
      })
    }
    const { getEarlierBulletins, BULLETINS_PER_PAGE } = await import('@/bulletins/queries')
    // Every column count the grid uses divides a page evenly
    for (const columns of [2, 3, 4]) expect(BULLETINS_PER_PAGE % columns).toBe(0)

    const first = await getEarlierBulletins(1)
    expect(first.latest?.sunday).toBe(sundays[0])
    expect(first.docs.map((doc) => doc.sunday)).toEqual(sundays.slice(1, 13))
    expect(first.totalPages).toBe(2)

    const second = await getEarlierBulletins(2)
    expect(second.docs.map((doc) => doc.sunday)).toEqual(sundays.slice(13))
    expect((await getEarlierBulletins(3)).docs).toEqual([])
  })
})
