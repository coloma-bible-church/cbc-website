// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { DUPLICATE_WINDOW_MS, NOT_SET_UP } from '@/collections/GroupMePosts/endpoints/post'
import { GROUPME_POST_URL } from '@/groupme/bot'
import { splitAnnouncement } from '@/groupme/split'
import type { GroupMePost, User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Not a real bot: just easy to spot anywhere it mustn't be
const BOT_ID = 'test-bot-6f1e2d9c4b'

// Two paragraphs too long for one message
const TWO_PART = [
  `Church picnic. ${'Bring a dish to share. '.repeat(26).trim()}`,
  `Games and music. ${'Families of every size are welcome. '.repeat(16).trim()}`,
].join('\n\n')

let payload: Payload
let stop: () => Promise<void>
let editor: User
const tokens: Record<'admin' | 'editor' | 'noRole', string> = { admin: '', editor: '', noRole: '' }

// GroupMe, as the website sees it: 202 Accepted unless a test says otherwise
const groupMe = vi.fn<typeof fetch>()
const sentTo = () =>
  groupMe.mock.calls.map(([url, init]) => ({
    url: String(url),
    body: JSON.parse(String(init?.body)) as { bot_id: string; text: string },
  }))

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('groupMePosts'))
  const password = 'groupme-test-password'
  // The first account is an admin, later ones editors
  const account = async (email: string, roles?: User['roles']) => {
    let user = await payload.create({ collection: 'users', data: { email, password } })
    if (roles) user = await payload.update({ collection: 'users', id: user.id, data: { roles } })
    const { token } = await payload.login({ collection: 'users', data: { email, password } })
    return { user, token: token! }
  }
  tokens.admin = (await account('admin@example.test')).token
  ;({ user: editor, token: tokens.editor } = await account('editor@example.test'))
  // An account an admin took every role from
  tokens.noRole = (await account('former@example.test', [])).token
})

afterAll(async () => {
  await stop?.()
})

beforeEach(async () => {
  vi.stubEnv('GROUPME_BOT_ID', BOT_ID)
  vi.stubGlobal('fetch', groupMe)
  groupMe.mockImplementation(async () => new Response(null, { status: 202 }))
  // Each test starts with no posts, so the duplicate check only sees its own
  await payload.db.deleteMany({ collection: 'groupme-posts', where: {} })
})

afterEach(() => {
  groupMe.mockReset()
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

// Payload's REST API, as the admin calls it; null is someone not signed in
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
const post = (text: string, as: Caller = 'editor') =>
  api('/groupme-posts/post', { method: 'POST', body: JSON.stringify({ text }) }, as)

const records = async () =>
  (await payload.find({ collection: 'groupme-posts', depth: 0, sort: 'createdAt' }))
    .docs as GroupMePost[]

describe('posting an announcement to GroupMe', () => {
  it('posts each message as the bot, in order, and records who posted what', async () => {
    const parts = splitAnnouncement(TWO_PART)
    expect(parts).toHaveLength(2)

    const res = await post(`  ${TWO_PART.replace(/\n/g, '\r\n')}\n`)
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      message: 'Posted to GroupMe as 2 messages.',
      post: { outcome: 'sent', messages: 2, messagesSent: 2 },
    })

    expect(sentTo()).toEqual(
      parts.map((text) => ({ url: GROUPME_POST_URL, body: { bot_id: BOT_ID, text } })),
    )
    expect(groupMe.mock.calls[0][1]).toMatchObject({ method: 'POST' })

    expect(await records()).toEqual([
      expect.objectContaining({
        text: TWO_PART,
        summary: 'Church picnic. Bring a dish to share. Bring a dish to share. Bring a dish to sh…',
        outcome: 'sent',
        messages: 2,
        messagesSent: 2,
        postedBy: editor.id,
        statusCode: null,
        error: null,
      }),
    ])
  })

  it('turns away an empty announcement or one that’s too long, without posting', async () => {
    let res = await post(' \n ')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: 'Write the announcement first.' })
    res = await post('x'.repeat(5001))
    expect(res.status).toBe(400)
    res = await api('/groupme-posts/post', { method: 'POST', body: '{"text":42}' }, 'editor')
    expect(res.status).toBe(400)
    expect(groupMe).not.toHaveBeenCalled()
    expect(await records()).toEqual([])
  })
})

describe('who can post and read', () => {
  it('turns away anyone not signed in, or without the editor or admin role', async () => {
    for (const as of [null, 'noRole'] as const) {
      expect((await post('Hello', as)).status).toBe(403)
      expect((await api('/groupme-posts', {}, as)).status).toBe(403)
    }
    expect(groupMe).not.toHaveBeenCalled()
    expect(await records()).toEqual([])
  })

  it('lets editors and admins post and read the record', async () => {
    expect((await post('From an editor')).status).toBe(200)
    expect((await post('From an admin', 'admin')).status).toBe(200)
    for (const as of ['editor', 'admin'] as const) {
      const res = await api('/groupme-posts?sort=createdAt', {}, as)
      expect(res.status).toBe(200)
      const { docs } = (await res.json()) as { docs: GroupMePost[] }
      expect(docs.map((doc) => doc.text)).toEqual(['From an editor', 'From an admin'])
    }
  })

  it('lets nobody add, change or delete a record, admins included', async () => {
    await post('Choir practice moves to 6 pm')
    const [record] = await records()
    for (const as of ['editor', 'admin'] as const) {
      const create = await api(
        '/groupme-posts',
        { method: 'POST', body: JSON.stringify({ text: 'Forged', outcome: 'sent', messages: 1 }) },
        as,
      )
      expect(create.status).toBe(403)
      const update = await api(
        `/groupme-posts/${record.id}`,
        { method: 'PATCH', body: JSON.stringify({ text: 'Rewritten' }) },
        as,
      )
      expect(update.status).toBe(403)
      expect((await api(`/groupme-posts/${record.id}`, { method: 'DELETE' }, as)).status).toBe(403)
    }
    expect(await records()).toEqual([expect.objectContaining({ text: record.text })])
    // Posting is the endpoint's job; nothing else reaches GroupMe
    expect(groupMe).toHaveBeenCalledTimes(1)
  })
})

describe('the bot id', () => {
  it('never appears in answers, records or logs, whether the post works or fails', async () => {
    const logs = (['debug', 'info', 'warn', 'error'] as const).map((level) =>
      vi.spyOn(payload.logger, level),
    )
    const answers: string[] = []
    answers.push(await (await post(TWO_PART)).text())
    groupMe.mockResolvedValue(new Response(JSON.stringify({ bot_id: BOT_ID }), { status: 400 }))
    answers.push(await (await post('A second announcement')).text())
    groupMe.mockRejectedValue(new TypeError(`fetch failed for ${BOT_ID}`))
    answers.push(await (await post('A third announcement')).text())
    answers.push(await (await api('/groupme-posts?depth=2', {}, 'admin')).text())
    // Each was posted with it, so it was there to leak
    expect(sentTo().map(({ body }) => body.bot_id)).toEqual([BOT_ID, BOT_ID, BOT_ID, BOT_ID])

    const stored = await payload.db.find({ collection: 'groupme-posts', where: {}, limit: 0 })
    expect(stored.docs).toHaveLength(3)
    const logged = logs.flatMap((spy) => spy.mock.calls)
    expect(logged.length).toBeGreaterThan(0)
    for (const seen of [...answers, JSON.stringify(stored.docs), JSON.stringify(logged)]) {
      expect(seen).not.toContain(BOT_ID)
    }
  })
})

describe('double posting', () => {
  it('turns away the same text within 10 minutes, even with different line endings or spacing', async () => {
    expect((await post('Choir practice moves to 6 pm.\nSee you there!')).status).toBe(200)
    const again = await post('  Choir practice moves to 6 pm.\r\nSee you there!\n')
    expect(again.status).toBe(409)
    expect((await again.json()).message).toMatch(
      /^This announcement was posted to GroupMe less than a minute ago\. The same text can be posted again 10 minutes/,
    )
    // Something else is fine
    expect((await post('Choir practice moves to 7 pm.\nSee you there!')).status).toBe(200)
    expect(groupMe).toHaveBeenCalledTimes(2)
    expect(await records()).toHaveLength(2)
  })

  it('turns away the second of two clicks at once', async () => {
    const [first, second] = await Promise.all([
      post('Youth group tonight'),
      post('Youth group tonight'),
    ])
    expect([first.status, second.status].sort()).toEqual([200, 409])
    expect(groupMe).toHaveBeenCalledTimes(1)
  })

  it('allows the same text again once 10 minutes have passed', async () => {
    expect((await post('Prayer meeting at 7')).status).toBe(200)
    const [record] = await records()
    const minutes = (n: number) => new Date(Date.now() - n * 60_000).toISOString()
    expect(DUPLICATE_WINDOW_MS).toBe(10 * 60_000)

    await payload.db.updateOne({
      collection: 'groupme-posts',
      id: record.id,
      data: { createdAt: minutes(9) },
    })
    const again = await post('Prayer meeting at 7')
    expect(again.status).toBe(409)
    expect((await again.json()).message).toMatch(/posted to GroupMe 9 minutes ago/)

    await payload.db.updateOne({
      collection: 'groupme-posts',
      id: record.id,
      data: { createdAt: minutes(11) },
    })
    expect((await post('Prayer meeting at 7')).status).toBe(200)
    expect(groupMe).toHaveBeenCalledTimes(2)
  })

  it('allows a retry straight away when GroupMe took none of it, but not when it took part', async () => {
    groupMe.mockResolvedValueOnce(new Response(null, { status: 503 }))
    expect((await post('Snow day: no service today')).status).toBe(502)
    expect((await post('Snow day: no service today')).status).toBe(200)

    groupMe
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 500 }))
    expect((await post(TWO_PART)).status).toBe(502)
    const retry = await post(TWO_PART)
    expect(retry.status).toBe(409)
    expect((await retry.json()).message).toBe(
      'Part of this announcement (1 of 2 messages) was posted to GroupMe less than a minute ago. ' +
        'Check the group, then post only what’s missing.',
    )
  })
})

describe('when GroupMe doesn’t take it', () => {
  it('records the status code and tells the editor', async () => {
    groupMe.mockResolvedValue(new Response('{"meta":{"code":404}}', { status: 404 }))
    const res = await post('Bible study is cancelled')
    expect(res.status).toBe(502)
    const { message, post: result } = await res.json()
    expect(message).toMatch(/^It wasn’t posted\. GroupMe turned the message away \(HTTP 404\)/)
    expect(result).toMatchObject({ outcome: 'failed', messages: 1, messagesSent: 0 })
    expect(await records()).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        messagesSent: 0,
        statusCode: 404,
        error: expect.stringContaining('HTTP 404'),
      }),
    ])
  })

  it('stops at the first message GroupMe turns away, and says how far it got', async () => {
    groupMe
      .mockResolvedValueOnce(new Response(null, { status: 202 }))
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
    const res = await post(TWO_PART)
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe(
      'Only the first of the 2 messages was posted. GroupMe is limiting how fast the bot posts ' +
        '(HTTP 429). Wait a few minutes.',
    )
    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'failed', messages: 2, messagesSent: 1, statusCode: 429 }),
    ])
  })

  it('records a failure to reach GroupMe, or no answer in time, without a status code', async () => {
    groupMe.mockRejectedValueOnce(new TypeError('fetch failed'))
    let res = await post('Office closed Monday')
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe('The website couldn’t reach GroupMe. Try again later.')

    groupMe.mockRejectedValueOnce(new DOMException('The operation timed out.', 'TimeoutError'))
    res = await post('Office closed Tuesday')
    expect((await res.json()).message).toMatch(/^GroupMe didn’t answer within 10 seconds/)

    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'failed', messagesSent: 0, statusCode: null }),
      expect.objectContaining({ outcome: 'failed', messagesSent: 0, statusCode: null }),
    ])
    // Each waits no longer than that for GroupMe
    expect(groupMe.mock.calls[0][1]?.signal).toBeInstanceOf(AbortSignal)
  })
})

describe('before GroupMe is set up', () => {
  it.each([undefined, '', '   '])(
    'says so, and posts and records nothing (setting %j)',
    async (value) => {
      vi.stubEnv('GROUPME_BOT_ID', value)
      const res = await post('Hello')
      expect(res.status).toBe(503)
      expect(await res.json()).toEqual({ message: NOT_SET_UP })
      expect(groupMe).not.toHaveBeenCalled()
      expect(await records()).toEqual([])
    },
  )

  it('still turns away anyone who couldn’t post anyway', async () => {
    vi.stubEnv('GROUPME_BOT_ID', undefined)
    expect((await post('Hello', null)).status).toBe(403)
  })
})
