// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  type MockInstance,
  vi,
} from 'vitest'

import { DEFAULT_MESSAGE_RECIPIENT } from '@/messages/email'
import { MAX_LENGTH, RESULTS } from '@/messages/form'
import { checkFormToken, formToken } from '@/messages/token'
import type { ActivityEntry, Message, User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Saving Site settings asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>
let editor: User
const password = 'contact-messages-test-password'
const tokens: Record<'admin' | 'editor', string> = { admin: '', editor: '' }
let sendEmail: MockInstance<Payload['sendEmail']>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('contactMessages'))
  // The first account is an admin, later ones editors
  await payload.create({
    collection: 'users',
    data: { email: 'admin@example.test', password, name: 'Ada Admin' },
  })
  // Messages are the Office role's, and Site settings, where they're sent, Pages'
  editor = await payload.create({
    collection: 'users',
    data: {
      email: 'editor@example.test',
      password,
      name: 'Ed Editor',
      roles: ['office', 'pages'],
    },
  })
  for (const who of ['admin', 'editor'] as const) {
    const email = `${who}@example.test`
    tokens[who] = (await payload.login({ collection: 'users', data: { email, password } })).token!
  }
})

afterAll(async () => {
  await stop?.()
})

beforeEach(() => {
  // Never a real email: Payload's own adapter only writes it to the log, but the tests watch it
  sendEmail = vi.spyOn(payload, 'sendEmail').mockResolvedValue(undefined)
})

afterEach(() => {
  vi.restoreAllMocks()
})

const ANN = {
  name: 'Ann Lee',
  email: 'ann@example.test',
  phone: '(269) 555-0100',
  message: 'Could someone call me about the <b>Sunday school</b> class?\nThank you!',
}

/** The token on a page made `age` milliseconds ago */
const pageToken = (age = 60_000) => formToken(payload.secret, Date.now() - age)

/** What the form sends: the visitor's details, the page's token and the empty hidden field */
const form = (overrides: Record<string, string> = {}) => ({
  ...ANN,
  token: pageToken(),
  contact_hp_note: '',
  ...overrides,
})

type Options = { json?: boolean; headers?: Record<string, string>; body?: BodyInit }

/** Posts to the endpoint as the page's form does: as a form, and with JavaScript asking for JSON */
const send = (fields: Record<string, string>, { json = false, headers, body }: Options = {}) =>
  handleEndpoints({
    config: payload.config,
    request: new Request('http://localhost/api/contact', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded',
        ...(json ? { Accept: 'application/json' } : {}),
        ...headers,
      },
      body: body ?? new URLSearchParams(fields).toString(),
    }),
  })

/** Payload's REST API, as the admin calls it; null is someone not signed in */
const api = (path: string, init: RequestInit = {}, as: keyof typeof tokens | null = null) =>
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

const messages = async () =>
  (
    await payload.find({
      collection: 'messages',
      sort: 'id',
      pagination: false,
      depth: 0,
    })
  ).docs as Message[]
const count = async () => (await payload.count({ collection: 'messages' })).totalDocs
const newest = async () => (await messages()).at(-1)!

describe('sending a message without JavaScript', () => {
  it('saves it, emails it with the visitor as the reply-to, and goes back to the page saying so', async () => {
    const res = await send(form())
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/contact?sent=1#send-a-message')

    const saved = await newest()
    expect(saved).toMatchObject({
      name: 'Ann Lee',
      email: 'ann@example.test',
      phone: '(269) 555-0100',
      message: ANN.message,
      page: '/contact',
      replied: false,
      emailed: true,
    })

    expect(sendEmail).toHaveBeenCalledTimes(1)
    const email = sendEmail.mock.calls[0][0]
    expect(email).toMatchObject({
      to: DEFAULT_MESSAGE_RECIPIENT,
      replyTo: { name: 'Ann Lee', address: 'ann@example.test' },
      subject: 'Website message from Ann Lee',
    })
    expect(email.text).toContain(ANN.message)
    expect(email.text).toContain(`/admin/collections/messages/${saved.id}`)
    // What the visitor typed shows as typed, never as HTML
    expect(email.html).toContain('the &#60;b&#62;Sunday school&#60;/b&#62; class?<br>Thank you!')
    expect(email.html).not.toContain('<b>Sunday')
  })

  it('goes back to the page with the reason when the message can’t be sent', async () => {
    const before = await count()
    const res = await send(form({ name: '' }))
    expect(res.status).toBe(303)
    expect(res.headers.get('location')).toBe('/contact?error=invalid#send-a-message')
    expect(await count()).toBe(before)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it('keeps an empty phone number empty', async () => {
    await send(form({ phone: '' }))
    expect((await newest()).phone ?? null).toBeNull()
  })
})

describe('sending a message with JavaScript', () => {
  it('answers in JSON, with the page’s own words', async () => {
    const res = await send(form(), { json: true })
    expect(res.status).toBe(200)
    expect(res.headers.get('cache-control')).toBe('no-store')
    expect(await res.json()).toEqual({ ok: true, code: 'sent', message: RESULTS.sent })
  })

  it('says what’s wrong with each field, and saves and sends nothing', async () => {
    const before = await count()
    const res = await send(form({ name: ' ', email: 'ann', message: '' }), { json: true })
    expect(res.status).toBe(400)
    expect(await res.json()).toMatchObject({
      ok: false,
      code: 'invalid',
      errors: {
        name: 'Enter your name.',
        email: 'Enter your email address like name@example.com.',
        message: 'Write your message.',
      },
    })
    expect(await count()).toBe(before)
    expect(sendEmail).not.toHaveBeenCalled()
  })

  it.each([
    ['a message that is too long', { message: 'x'.repeat(MAX_LENGTH.message + 1) }, 'message'],
    [
      'more than 3 links',
      { message: 'https://a.test http://b.test www.c.test https://www.d.test' },
      'message',
    ],
    ['a link for a name', { name: 'Cheap pills https://spam.test' }, 'name'],
    ['a name that is too long', { name: 'A'.repeat(MAX_LENGTH.name + 1) }, 'name'],
    // One address only: it becomes the email's reply-to
    ['two email addresses', { email: 'ann@example.test, bob@example.test' }, 'email'],
    ['an address with a display name', { email: 'Ann <ann@example.test>' }, 'email'],
    ['a phone number without one', { phone: 'call me' }, 'phone'],
  ])('turns away %s', async (_, overrides, field) => {
    const res = await send(form(overrides), { json: true })
    expect(res.status).toBe(400)
    const { errors } = (await res.json()) as { errors: Record<string, string> }
    expect(Object.keys(errors)).toEqual([field])
  })

  it('accepts a message at the limits', async () => {
    const message = `${'x'.repeat(MAX_LENGTH.message - 60)} https://a.test https://b.test www.c.test`
    const res = await send(form({ message: message.padEnd(MAX_LENGTH.message, '.') }), {
      json: true,
    })
    expect(res.status).toBe(200)
    expect((await newest()).message).toHaveLength(MAX_LENGTH.message)
  })

  it('takes JSON too', async () => {
    const res = await send(
      {},
      {
        json: true,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(form()),
      },
    )
    expect(res.status).toBe(200)
  })
})

describe('spam', () => {
  it('drops a message with the hidden field filled in, answering as if it were sent', async () => {
    const before = await count()
    const info = vi.spyOn(payload.logger, 'info')
    const filled = form({ contact_hp_note: 'https://spam.test' })

    const plain = await send(filled)
    expect(plain.status).toBe(303)
    expect(plain.headers.get('location')).toBe('/contact?sent=1#send-a-message')
    const json = await send(filled, { json: true })
    expect(json.status).toBe(200)
    expect(await json.json()).toEqual({ ok: true, code: 'sent', message: RESULTS.sent })

    expect(await count()).toBe(before)
    expect(sendEmail).not.toHaveBeenCalled()
    // The log says it was dropped, without what it said
    expect(JSON.stringify(info.mock.calls)).toContain('hidden field')
    expect(JSON.stringify(info.mock.calls)).not.toMatch(/Ann|Sunday school|spam\.test/)
  })

  it('turns away a message sent within seconds of the page', async () => {
    const res = await send(form({ token: pageToken(1_000) }), { json: true })
    expect(res.status).toBe(400)
    const reply = await res.json()
    expect(reply).toMatchObject({ ok: false, code: 'early', message: RESULTS.early })
    // The page's token works once it's old enough
    expect(reply.token).toBeUndefined()
  })

  it('turns away a message without the page’s token, or with one the site didn’t make', async () => {
    const before = await count()
    const issued = Date.now() - 60_000
    const real = formToken(payload.secret, issued)
    const signature = real.split('.')[1]
    for (const token of [
      '',
      'nonsense',
      // An earlier time with the real signature
      `${issued - 60_000}.${signature}`,
      formToken('not the site’s secret', issued),
    ]) {
      const res = await send(form({ token }), { json: true })
      expect(res.status, token).toBe(400)
      const reply = await res.json()
      expect(reply.code, token).toBe('reload')
      // With a new one, so the same page can send again in a few seconds
      expect(checkFormToken(reply.token, payload.secret, Date.now() + 5_000)).toBe('ok')
    }
    expect(await count()).toBe(before)

    const plain = await send(form({ token: 'nonsense' }))
    expect(plain.headers.get('location')).toBe('/contact?error=reload#send-a-message')
  })

  it('turns away a page left open over a day, with a new token', async () => {
    const res = await send(form({ token: pageToken(25 * 60 * 60 * 1000) }), { json: true })
    expect(res.status).toBe(400)
    const reply = await res.json()
    expect(reply.code).toBe('expired')
    expect(typeof reply.token).toBe('string')
  })

  it('turns away a body far bigger than any message, and anything but a form or JSON', async () => {
    const huge = await send(form({ message: 'x'.repeat(200_000) }), { json: true })
    expect(huge.status).toBe(413)
    const data = new FormData()
    for (const [name, value] of Object.entries(form())) data.append(name, value)
    const multipart = await handleEndpoints({
      config: payload.config,
      request: new Request('http://localhost/api/contact', {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body: data,
      }),
    })
    expect(multipart.status).toBe(415)
  })
})

describe('when the email can’t be sent', () => {
  it('keeps the message, tells the visitor it was sent, and logs it without its words', async () => {
    sendEmail.mockRejectedValue(new Error('Error sending email: 403 ErrorAccessDenied'))
    const error = vi.spyOn(payload.logger, 'error')

    const res = await send(form(), { json: true })
    expect(res.status).toBe(200)
    expect((await res.json()).ok).toBe(true)

    const saved = await newest()
    expect(saved).toMatchObject({ name: 'Ann Lee', emailed: false })
    expect(error).toHaveBeenCalledWith(
      expect.objectContaining({
        msg: expect.stringContaining(`Couldn't email message ${saved.id}`),
      }),
    )
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/Ann|ann@example|Sunday school/)
  })
})

describe('when the message can’t be saved', () => {
  it('tells the visitor it failed and logs nothing of what they wrote', async () => {
    const leaky = Object.assign(
      new Error(
        'Failed query: insert into "messages"\nparams: Ann Lee,ann@example.test,Sunday school',
      ),
      { params: ['Ann Lee', 'ann@example.test'], cause: { code: '57P01' } },
    )
    vi.spyOn(payload, 'create').mockRejectedValue(leaky)
    const error = vi.spyOn(payload.logger, 'error')

    const res = await send(form(), { json: true })
    expect(res.status).toBe(500)
    expect(error).toHaveBeenCalledWith(expect.objectContaining({ errorCode: '57P01' }))
    expect(JSON.stringify(error.mock.calls)).not.toMatch(/Ann|ann@example|Sunday school/)
  })
})

describe('a post from another website', () => {
  it('is turned away, and the site’s own is not', async () => {
    const before = await count()
    const cross = await send(form(), { json: true, headers: { 'Sec-Fetch-Site': 'cross-site' } })
    expect(cross.status).toBe(403)
    const other = await send(form(), { json: true, headers: { Origin: 'https://spam.example' } })
    expect(other.status).toBe(403)
    expect(await count()).toBe(before)

    const own = await send(form(), {
      json: true,
      headers: { Origin: payload.config.csrf[0], 'Sec-Fetch-Site': 'same-origin' },
    })
    expect(own.status).toBe(200)
  })
})

describe('where messages go', () => {
  it('is the address an admin sets in Site settings, which only admins can see', async () => {
    await payload.updateGlobal({
      slug: 'site-settings',
      data: { contactFormRecipient: 'office@example.test' },
    })
    try {
      await send(form())
      expect(sendEmail.mock.calls[0][0].to).toBe('office@example.test')

      const asAdmin = await (await api('/globals/site-settings', {}, 'admin')).json()
      expect(asAdmin.contactFormRecipient).toBe('office@example.test')
      for (const who of ['editor', null] as const) {
        const settings = await (await api('/globals/site-settings', {}, who)).json()
        expect(settings.email, String(who)).toBeDefined()
        expect(settings, String(who)).not.toHaveProperty('contactFormRecipient')
      }

      // An editor saving Site settings can't change it
      const saved = await api(
        '/globals/site-settings',
        { method: 'POST', body: JSON.stringify({ contactFormRecipient: 'someone@example.test' }) },
        'editor',
      )
      expect(saved.status).toBe(200)
      const after = await payload.findGlobal({ slug: 'site-settings' })
      expect(after.contactFormRecipient).toBe('office@example.test')
    } finally {
      await payload.updateGlobal({ slug: 'site-settings', data: { contactFormRecipient: '' } })
    }
  })

  it('is info@colomabible.org when Site settings leaves it empty', async () => {
    await send(form())
    expect(sendEmail.mock.calls[0][0].to).toBe('info@colomabible.org')
  })
})

describe('who can see messages', () => {
  it('turns away anyone not signed in, through the API', async () => {
    await send(form())
    const { id } = await newest()
    for (const [path, init] of [
      ['/messages', {}],
      [`/messages/${id}`, {}],
      ['/messages', { method: 'POST', body: JSON.stringify(ANN) }],
      [`/messages/${id}`, { method: 'PATCH', body: JSON.stringify({ replied: true }) }],
      [`/messages/${id}`, { method: 'DELETE' }],
    ] as const) {
      const res = await api(path, init)
      expect(res.status, `${init.method ?? 'GET'} ${path}`).toBe(403)
    }
    await expect(
      payload.find({ collection: 'messages', overrideAccess: false, user: null }),
    ).rejects.toThrow()
    expect((await payload.findByID({ collection: 'messages', id })).replied).toBe(false)
  })

  it('lets editors read them and tick Replied, but not change what was sent or add one', async () => {
    await send(form())
    const { id } = await newest()
    const list = await api('/messages', {}, 'editor')
    expect(list.status).toBe(200)
    expect((await list.json()).docs[0]).toMatchObject({ id, name: 'Ann Lee' })

    const ticked = await api(
      `/messages/${id}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ replied: true, name: 'Someone else', emailed: false }),
      },
      'editor',
    )
    expect(ticked.status).toBe(200)
    expect(await payload.findByID({ collection: 'messages', id })).toMatchObject({
      replied: true,
      name: 'Ann Lee',
      emailed: true,
    })

    const added = await api('/messages', { method: 'POST', body: JSON.stringify(ANN) }, 'editor')
    expect(added.status).toBe(403)
    expect((await api(`/messages/${id}`, { method: 'DELETE' }, 'editor')).status).toBe(200)
  })

  it('lists them newest first, with when, name, email and replied', () => {
    const { admin, defaultSort } = payload.collections.messages.config
    expect(defaultSort).toBe('-createdAt')
    expect(admin.defaultColumns).toEqual(['createdAt', 'name', 'email', 'replied', 'emailed'])
  })
})

describe('the activity log', () => {
  // Since `since`: SQLite gives a new message the id of a deleted newest one
  const entriesAbout = async (id: number, since: string) =>
    (
      await payload.find({
        collection: 'activity',
        where: {
          and: [
            { itemType: { equals: 'messages' } },
            { docId: { equals: String(id) } },
            { createdAt: { greater_than_equal: since } },
          ],
        },
        sort: 'id',
        depth: 0,
        pagination: false,
      })
    ).docs as ActivityEntry[]

  it('records that a visitor sent a message, for admins only, without who or what', async () => {
    const since = new Date().toISOString()
    await send(form())
    const { id } = await newest()
    const entries = await entriesAbout(id, since)
    // Only the message: not the website noting the email went out
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      action: 'messageSent',
      who: 'a visitor',
      user: null,
      itemType: 'messages',
      title: null,
      changedFields: [],
      audience: 'admins',
      summary: 'A visitor sent a message from the Contact page',
    })
    expect(JSON.stringify(entries)).not.toMatch(/Ann|ann@example|555-0100|Sunday school/)

    const editorsSee = await payload.find({
      collection: 'activity',
      where: { docId: { equals: String(id) } },
      overrideAccess: false,
      user: editor,
    })
    expect(editorsSee.docs).toHaveLength(0)
  })

  it('records staff ticking Replied, by field name only', async () => {
    const since = new Date().toISOString()
    await send(form())
    const { id } = await newest()
    await api(
      `/messages/${id}`,
      { method: 'PATCH', body: JSON.stringify({ replied: true }) },
      'editor',
    )
    const entries = await entriesAbout(id, since)
    expect(entries.at(-1)).toMatchObject({
      action: 'updated',
      who: 'Ed Editor (editor@example.test)',
      changedFields: ['replied'],
      title: null,
      audience: 'admins',
    })
    expect(JSON.stringify(entries)).not.toMatch(/Ann|ann@example/)
  })
})
