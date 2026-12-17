// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { microsoftGraphAdapter, toGraphMessage, toRecipients } from '@/email/microsoftGraphAdapter'

const SENDER = 'no-reply@example.org'
const ARGS = {
  defaultFromAddress: SENDER,
  defaultFromName: 'Church',
  defaultReplyTo: 'office@example.org',
}

describe('toRecipients', () => {
  it('parses strings, lists, display names and address objects', () => {
    expect(
      toRecipients([
        'Ann Smith <ann@example.org>, bob@example.org',
        '"Doe, Jane" <jane@example.org>; carl@example.org',
        { name: 'Dee', address: 'dee@example.org' },
      ]),
    ).toEqual([
      { emailAddress: { address: 'ann@example.org', name: 'Ann Smith' } },
      { emailAddress: { address: 'bob@example.org' } },
      { emailAddress: { address: 'jane@example.org', name: 'Doe, Jane' } },
      { emailAddress: { address: 'carl@example.org' } },
      { emailAddress: { address: 'dee@example.org', name: 'Dee' } },
    ])
  })

  it('returns an empty list for missing or blank addresses', () => {
    expect(toRecipients(undefined)).toEqual([])
    expect(toRecipients(' , ')).toEqual([])
  })
})

describe('toGraphMessage', () => {
  it('always sends as the mailbox, keeping the display name', () => {
    const message = toGraphMessage(
      {
        from: 'Someone <someone@elsewhere.example>',
        to: 'ann@example.org',
        replyTo: 'visitor@example.com',
        subject: 'Hello',
        html: '<p>Hi</p>',
        text: 'Hi',
      },
      ARGS,
    )
    expect(message.from).toEqual({ emailAddress: { address: SENDER, name: 'Someone' } })
    expect(message.replyTo).toEqual([{ emailAddress: { address: 'visitor@example.com' } }])
    expect(message.body).toEqual({ contentType: 'HTML', content: '<p>Hi</p>' })
  })

  it('falls back to the default name and plain text', () => {
    const message = toGraphMessage({ to: 'ann@example.org', text: 'Hi' }, ARGS)
    expect(message.from.emailAddress.name).toBe('Church')
    expect(message.body).toEqual({ contentType: 'Text', content: 'Hi' })
    expect(message.subject).toBe('')
  })

  it('sends replies to the default instead of the mailbox, which discards them', () => {
    const office = [{ emailAddress: { address: 'office@example.org' } }]
    expect(toGraphMessage({ to: 'ann@example.org' }, ARGS).replyTo).toEqual(office)
    expect(
      toGraphMessage({ to: 'ann@example.org', replyTo: 'No-Reply@example.org' }, ARGS).replyTo,
    ).toEqual(office)
  })

  it('base64-encodes attachments', () => {
    const message = toGraphMessage(
      {
        to: 'ann@example.org',
        attachments: [{ filename: 'a.txt', content: 'hi', contentType: 'text/plain' }],
      },
      ARGS,
    )
    expect(message.attachments).toEqual([
      {
        '@odata.type': '#microsoft.graph.fileAttachment',
        name: 'a.txt',
        contentType: 'text/plain',
        contentBytes: 'aGk=',
      },
    ])
  })
})

describe('microsoftGraphAdapter', () => {
  const fetchMock = vi.fn<typeof fetch>()

  beforeEach(() => {
    vi.stubGlobal('fetch', fetchMock)
    vi.stubEnv('IDENTITY_ENDPOINT', 'http://identity.local/msi/token')
    vi.stubEnv('IDENTITY_HEADER', 'header-value')
  })

  afterEach(() => {
    fetchMock.mockReset()
    vi.unstubAllGlobals()
    vi.unstubAllEnvs()
  })

  const tokenResponse = () =>
    Response.json({
      access_token: 'token-1',
      expires_on: String(Math.floor(Date.now() / 1000) + 3600),
    })

  const sendEmail = () =>
    microsoftGraphAdapter(ARGS)({
      payload: {} as never,
    }).sendEmail

  it('gets a managed identity token, then posts to sendMail', async () => {
    fetchMock
      .mockResolvedValueOnce(tokenResponse())
      .mockResolvedValueOnce(new Response(null, { status: 202 }))

    const send = sendEmail()
    await expect(send({ to: 'ann@example.org', subject: 'Hi', text: 'Hi' })).resolves.toEqual({
      status: 202,
    })

    const [tokenUrl, tokenInit] = fetchMock.mock.calls[0]
    expect(tokenUrl).toBe(
      'http://identity.local/msi/token?api-version=2019-08-01&resource=https%3A%2F%2Fgraph.microsoft.com',
    )
    expect(tokenInit?.headers).toEqual({ 'X-IDENTITY-HEADER': 'header-value' })

    const [url, init] = fetchMock.mock.calls[1]
    expect(url).toBe('https://graph.microsoft.com/v1.0/users/no-reply%40example.org/sendMail')
    expect(init?.headers).toMatchObject({ Authorization: 'Bearer token-1' })
    expect(JSON.parse(init?.body as string)).toMatchObject({
      message: { toRecipients: [{ emailAddress: { address: 'ann@example.org' } }], subject: 'Hi' },
      saveToSentItems: false,
    })

    // The token is cached
    fetchMock.mockResolvedValueOnce(new Response(null, { status: 202 }))
    await send({ to: 'ann@example.org', text: 'Again' })
    expect(fetchMock).toHaveBeenCalledTimes(3)
  })

  it('retries throttled requests, then reports Graph errors', async () => {
    vi.useFakeTimers()
    try {
      fetchMock
        .mockResolvedValueOnce(tokenResponse())
        .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'Retry-After': '2' } }))
        .mockResolvedValueOnce(
          Response.json(
            { error: { code: 'ErrorAccessDenied', message: 'Access is denied.' } },
            { status: 403 },
          ),
        )

      const result = sendEmail()({ to: 'ann@example.org', text: 'Hi' })
      const assertion = expect(result).rejects.toThrow(
        'Error sending email: 403 ErrorAccessDenied - Access is denied.',
      )
      await vi.advanceTimersByTimeAsync(2000)
      await assertion
      expect(fetchMock).toHaveBeenCalledTimes(3)
    } finally {
      vi.useRealTimers()
    }
  })

  it('refuses an email to more than 5 addresses, before calling Graph', async () => {
    const six = 'a@x.test, b@x.test; c@x.test, d@x.test, e@x.test, f@x.test'
    expect(() => toGraphMessage({ to: six }, ARGS)).toThrow('at most 5 addresses, not 6')
    expect(() =>
      toGraphMessage({ to: 'a@x.test', cc: 'b@x.test, c@x.test', bcc: 'd@x.test, e@x.test' }, ARGS),
    ).not.toThrow()

    await expect(sendEmail()({ to: six, subject: 'Hi', text: 'Hi' })).rejects.toThrow(
      'at most 5 addresses',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })

  it('fails clearly without a managed identity', async () => {
    vi.stubEnv('IDENTITY_ENDPOINT', '')
    await expect(sendEmail()({ to: 'ann@example.org', text: 'Hi' })).rejects.toThrow(
      'managed identity',
    )
    expect(fetchMock).not.toHaveBeenCalled()
  })
})
