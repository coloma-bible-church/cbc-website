// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DUPLICATE_WINDOW_MS,
  NOT_SET_UP,
  OFF_ON_STAGING,
} from '@/collections/GroupMePosts/endpoints/post'
import { MESSAGE_LIMIT, signature } from '@/groupme/announcement'
import { GROUPME_POST_URL, sendToGroupMe } from '@/groupme/bot'
import type { GroupMePost, User } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// Not a real bot: just easy to spot anywhere it mustn't be
const BOT_ID = 'test-bot-6f1e2d9c4b'

// Two paragraphs, as an editor might write them
const PICNIC = [
  'Church picnic this Sunday, right after the morning service, at the pavilion in the park.',
  'Games and music for all ages. Bring a dish to share. Families of every size are welcome!',
].join('\n\n')

let payload: Payload
let stop: () => Promise<void>
let editor: User
const tokens: Record<'admin' | 'editor' | 'noRole', string> = { admin: '', editor: '', noRole: '' }

// Every message ends with the poster's name
const EDITOR_NAME = 'Edna Editor'
const SIGNED = signature(EDITOR_NAME)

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
  // The first account is an admin; the others have the roles given
  const account = async (email: string, name: string, roles?: User['roles']) => {
    let user = await payload.create({ collection: 'users', data: { email, name, password } })
    if (roles) user = await payload.update({ collection: 'users', id: user.id, data: { roles } })
    const { token } = await payload.login({ collection: 'users', data: { email, password } })
    return { user, token: token! }
  }
  tokens.admin = (await account('admin@example.test', 'Ada Admin')).token
  // Posting is the Office role's
  ;({ user: editor, token: tokens.editor } = await account('editor@example.test', EDITOR_NAME, [
    'office',
  ]))
  // An account an admin took every role from
  tokens.noRole = (await account('former@example.test', 'Fred Former', [])).token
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

// How Node's fetch fails: before it connects (nothing sent), when the connection drops (maybe
// sent), and when AbortSignal.timeout gives up (maybe sent)
const fetchFailed = (code: string) =>
  new TypeError('fetch failed', { cause: Object.assign(new Error(code), { code }) })
const neverConnected = () => fetchFailed('ECONNREFUSED')
const connectionLost = () => fetchFailed('UND_ERR_SOCKET')
const timedOut = () => new DOMException('The operation timed out.', 'TimeoutError')

const records = async () =>
  (await payload.find({ collection: 'groupme-posts', depth: 0, sort: 'createdAt' }))
    .docs as GroupMePost[]

describe('posting an announcement to GroupMe', () => {
  it('posts it as one message from the bot, signed by the poster, and records who posted what', async () => {
    const res = await post(`  ${PICNIC.replace(/\n/g, '\r\n')}\n`)
    expect(res.status).toBe(200)
    expect(await res.json()).toEqual({
      message: 'Posted to GroupMe.',
      post: { id: expect.anything(), outcome: 'sent' },
    })

    // As it was written, with its ends trimmed and Windows line endings made plain, then the name
    expect(sentTo()).toEqual([
      { url: GROUPME_POST_URL, body: { bot_id: BOT_ID, text: `${PICNIC}\n—Edna Editor` } },
    ])
    expect(groupMe.mock.calls[0][1]).toMatchObject({ method: 'POST' })

    expect(await records()).toEqual([
      expect.objectContaining({
        text: PICNIC,
        summary: 'Church picnic this Sunday, right after the morning service, at the pavilion in…',
        outcome: 'sent',
        postedBy: editor.id,
        statusCode: null,
        error: null,
      }),
    ])
  })

  it('turns away an empty announcement or one over GroupMe’s limit, without posting', async () => {
    let res = await post(' \n ')
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({ message: 'Write the announcement first.' })
    // The name counts: 13 characters for its own line, the dash and "Edna Editor"
    res = await post('x'.repeat(MESSAGE_LIMIT - SIGNED.length + 1))
    expect(res.status).toBe(400)
    expect(await res.json()).toEqual({
      message:
        'GroupMe takes up to 1,000 characters a message, and this one has 1,001, counting the ' +
        '13 that sign it with your name. Shorten it, or post it in two parts.',
    })
    res = await api('/groupme-posts/post', { method: 'POST', body: '{"text":42}' }, 'editor')
    expect(res.status).toBe(400)
    expect(groupMe).not.toHaveBeenCalled()
    expect(await records()).toEqual([])
  })

  it('counts most emoji as two characters against GroupMe’s limit', async () => {
    // 494 emoji, a "!" and the 13 of the name make 1,002
    const res = await post(`${'😀'.repeat(494)}!`)
    expect(res.status).toBe(400)
    expect((await res.json()).message).toMatch(/this one has 1,002,/)
    expect(groupMe).not.toHaveBeenCalled()
    expect(await records()).toEqual([])
  })

  it('posts one of exactly 1,000 characters with the name, counted once its ends are trimmed', async () => {
    const longest = 'x'.repeat(MESSAGE_LIMIT - SIGNED.length)
    expect((await post(`\n ${longest} \r\n`)).status).toBe(200)
    expect(sentTo().map(({ body }) => body.text)).toEqual([`${longest}${SIGNED}`])
    expect(sentTo()[0].body.text).toHaveLength(MESSAGE_LIMIT)
  })

  it('signs with each poster’s own name, as their account saved it', async () => {
    const rename = (name: string) =>
      payload.update({ collection: 'users', id: editor.id, data: { name }, depth: 0 })
    // An account keeps its name on one line, so the signature is one line too
    await rename('  Edna \n  Editor ')
    try {
      expect((await post('From an editor')).status).toBe(200)
      expect((await post('From an admin', 'admin')).status).toBe(200)
      expect(sentTo().map(({ body }) => body.text)).toEqual([
        'From an editor\n—Edna Editor',
        'From an admin\n—Ada Admin',
      ])
      // The record keeps the announcement as written; postedBy says who signed it
      expect((await records()).map((r) => r.text)).toEqual(['From an editor', 'From an admin'])
    } finally {
      await rename(EDITOR_NAME)
    }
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

  it('lets the Office role and admins post and read the record', async () => {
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
        { method: 'POST', body: JSON.stringify({ text: 'Forged', outcome: 'sent' }) },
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
    answers.push(await (await post(PICNIC)).text())
    groupMe.mockResolvedValue(new Response(JSON.stringify({ bot_id: BOT_ID }), { status: 400 }))
    answers.push(await (await post('A second announcement')).text())
    groupMe.mockRejectedValue(new TypeError(`fetch failed for ${BOT_ID}`))
    answers.push(await (await post('A third announcement')).text())
    answers.push(await (await api('/groupme-posts?depth=2', {}, 'admin')).text())
    // Each was posted with it, so it was there to leak
    expect(sentTo().map(({ body }) => body.bot_id)).toEqual([BOT_ID, BOT_ID, BOT_ID])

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

  it('turns away the same text from a second editor, though it would be signed differently', async () => {
    expect((await post('Choir practice moves to 6 pm.')).status).toBe(200)
    expect((await post('Choir practice moves to 6 pm.', 'admin')).status).toBe(409)
    expect(groupMe).toHaveBeenCalledTimes(1)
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

  it('allows a retry straight away when GroupMe clearly didn’t take it', async () => {
    groupMe.mockResolvedValueOnce(new Response(null, { status: 400 }))
    expect((await post('Snow day: no service today')).status).toBe(502)
    groupMe.mockResolvedValueOnce(new Response(null, { status: 429 }))
    expect((await post('Snow day: no service today')).status).toBe(502)
    // Never connected, so nothing was sent
    groupMe.mockRejectedValueOnce(neverConnected())
    expect((await post('Snow day: no service today')).status).toBe(502)
    expect((await post('Snow day: no service today')).status).toBe(200)
    // Once it's there, not again
    expect((await post('Snow day: no service today')).status).toBe(409)
    expect(groupMe).toHaveBeenCalledTimes(4)
  })

  it.each([
    ['no answer in time', () => groupMe.mockRejectedValueOnce(timedOut())],
    ['the connection failing', () => groupMe.mockRejectedValueOnce(connectionLost())],
    ['a 5xx', () => groupMe.mockResolvedValueOnce(new Response(null, { status: 504 }))],
  ])('turns away the same text for 10 minutes after %s, since it may be there', async (_, fail) => {
    fail()
    const first = await post('Snow day: no service today')
    expect(first.status).toBe(502)
    expect((await first.json()).message).toMatch(
      /may or may not have arrived\. Check the group\. If it isn’t there, it can be posted again 10 minutes after this try/,
    )
    const again = await post('Snow day: no service today')
    expect(again.status).toBe(409)
    expect((await again.json()).message).toMatch(
      /^This announcement started posting to GroupMe less than a minute ago, and the website doesn’t know whether it got there\. Check the group\./,
    )
    expect(groupMe).toHaveBeenCalledTimes(1)

    // Once the 10 minutes are up, it can go
    const [record] = await records()
    await payload.db.updateOne({
      collection: 'groupme-posts',
      id: record.id,
      data: { createdAt: new Date(Date.now() - 11 * 60_000).toISOString() },
    })
    expect((await post('Snow day: no service today')).status).toBe(200)
  })

  it('turns away the same text while the website doesn’t know whether it got there', async () => {
    // As if the site restarted while it was posting
    await payload.create({
      collection: 'groupme-posts',
      data: { text: 'Potluck at noon', summary: 'Potluck at noon', outcome: 'sending' },
    })
    const again = await post('Potluck at noon')
    expect(again.status).toBe(409)
    expect((await again.json()).message).toMatch(
      /^This announcement started posting to GroupMe less than a minute ago, and the website doesn’t know whether it got there\. Check the group\./,
    )
    expect(groupMe).not.toHaveBeenCalled()
  })
})

describe('when GroupMe doesn’t take it', () => {
  it('records the status code and tells the editor', async () => {
    groupMe.mockResolvedValue(new Response('{"meta":{"code":404}}', { status: 404 }))
    const res = await post('Bible study is canceled')
    expect(res.status).toBe(502)
    const { message, post: result } = await res.json()
    expect(message).toMatch(/^It wasn’t posted\. GroupMe turned the message away \(HTTP 404\)/)
    expect(result).toEqual({ id: expect.anything(), outcome: 'failed' })
    expect(await records()).toEqual([
      expect.objectContaining({
        outcome: 'failed',
        statusCode: 404,
        error: expect.stringContaining('HTTP 404'),
      }),
    ])
  })

  it('says to shorten the text when GroupMe doesn’t accept it', async () => {
    groupMe.mockResolvedValue(new Response(null, { status: 400 }))
    const res = await post(PICNIC)
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe(
      'It wasn’t posted. GroupMe didn’t accept the message’s text (HTTP 400). Try shortening ' +
        'it; if a short test message fails too, an admin can check the bot, as “GroupMe ' +
        'announcements” in docs/OPERATIONS.md describes.',
    )
    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'failed', statusCode: 400 }),
    ])
  })

  it('says to wait when GroupMe is limiting how fast the bot posts', async () => {
    groupMe.mockResolvedValue(new Response(null, { status: 429 }))
    const res = await post(PICNIC)
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe(
      'It wasn’t posted. GroupMe is limiting how fast the bot posts (HTTP 429). Wait a few minutes.',
    )
    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'failed', statusCode: 429 }),
    ])
  })

  it('records a failure to reach GroupMe as not posted, without a status code', async () => {
    groupMe.mockRejectedValueOnce(neverConnected())
    const res = await post('Office closed Monday')
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe(
      'It wasn’t posted. The website couldn’t reach GroupMe. Try again later.',
    )
    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'failed', statusCode: null }),
    ])
  })

  it('records no clear answer as maybe posted, and tells the editor to check the group', async () => {
    groupMe.mockRejectedValueOnce(timedOut())
    let res = await post('Office closed Tuesday')
    expect(res.status).toBe(502)
    expect((await res.json()).message).toBe(
      'GroupMe didn’t answer within 10 seconds, so the message may or may not have arrived. ' +
        'Check the group. If it isn’t there, it can be posted again 10 minutes after this try: ' +
        'until then the website takes the same text for a double post.',
    )
    groupMe.mockRejectedValueOnce(connectionLost())
    res = await post('Office closed Wednesday')
    expect((await res.json()).message).toMatch(
      /^The connection to GroupMe failed before it answered, so the message may or may not have arrived\. Check the group\./,
    )
    groupMe.mockResolvedValueOnce(new Response(null, { status: 502 }))
    res = await post('Office closed Thursday')
    expect((await res.json()).message).toMatch(
      /^GroupMe had a problem of its own \(HTTP 502\), so the message may or may not have arrived\. Check the group\./,
    )

    expect(await records()).toEqual([
      expect.objectContaining({ outcome: 'unknown', statusCode: null, error: expect.any(String) }),
      expect.objectContaining({ outcome: 'unknown', statusCode: null }),
      expect.objectContaining({ outcome: 'unknown', statusCode: 502 }),
    ])
    // Each waits no longer than 10 seconds for GroupMe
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

describe('on the staging site', () => {
  beforeEach(() => {
    vi.stubEnv('SITE_ENVIRONMENT', 'staging')
  })

  it('says posting is switched off, and posts and records nothing, even with a bot id', async () => {
    const res = await post('Hello')
    expect(res.status).toBe(503)
    expect(await res.json()).toEqual({ message: OFF_ON_STAGING })
    expect(groupMe).not.toHaveBeenCalled()
    expect(await records()).toEqual([])
  })

  it('never reaches GroupMe, whatever the caller', async () => {
    expect(await sendToGroupMe(BOT_ID, 'Hello')).toMatchObject({ outcome: 'failed' })
    expect(groupMe).not.toHaveBeenCalled()
  })
})
