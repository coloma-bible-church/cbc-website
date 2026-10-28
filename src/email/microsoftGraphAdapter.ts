import { APIError, type PayloadEmailAdapter, type SendEmailOptions } from 'payload'

type Recipient = { emailAddress: { address: string; name?: string } }

// Payload types these fields with nodemailer's types, which aren't installed, so spell out the
// shapes Payload and the form builder actually pass
type Address = { address: string; name?: string }
type Addresses = string | Address | Array<string | Address> | undefined
type Attachment = { filename?: string; content?: unknown; contentType?: string; encoding?: string }

type Args = {
  /** The Microsoft 365 mailbox every email is sent from */
  defaultFromAddress: string
  defaultFromName: string
  /** Where replies go when an email doesn't set its own reply-to (the sending mailbox discards mail) */
  defaultReplyTo: string
}

const GRAPH = 'https://graph.microsoft.com'

// Payload's own emails go to one address and a form's to a few staff. More would mean a form's
// recipients came from what a visitor typed, making the church's mailbox a relay for spam.
export const MAX_RECIPIENTS = 5

/**
 * Sends Payload's emails through Microsoft Graph as one Microsoft 365 mailbox, signed in with the
 * App Service managed identity, so there is no secret to store or rotate. Exchange Online
 * (RBAC for Applications) only lets the identity send as that mailbox; see docs/OPERATIONS.md.
 */
export const microsoftGraphAdapter = (args: Args): PayloadEmailAdapter => {
  const { defaultFromAddress, defaultFromName } = args
  const getToken = managedIdentityToken(GRAPH)
  const url = `${GRAPH}/v1.0/users/${encodeURIComponent(defaultFromAddress)}/sendMail`

  return () => ({
    name: 'microsoft-graph',
    defaultFromAddress,
    defaultFromName,
    sendEmail: async (message) => {
      const body = JSON.stringify({
        message: toGraphMessage(message, args),
        // Password-reset links shouldn't sit in a mailbox. Exchange's message trace still
        // shows what was sent.
        saveToSentItems: false,
      })

      for (let attempt = 1; ; attempt++) {
        const res = await fetch(url, {
          body,
          headers: {
            Authorization: `Bearer ${await getToken()}`,
            'Content-Type': 'application/json',
          },
          method: 'POST',
        })
        // 202 Accepted, with no body
        if (res.ok) return { status: res.status }

        if ((res.status === 429 || res.status >= 500) && attempt < 3) {
          await new Promise((resolve) => setTimeout(resolve, retryDelay(res)))
          continue
        }
        // 500 keeps Graph's error out of API responses; Payload still logs it
        throw new APIError(`Error sending email: ${res.status} ${await errorText(res)}`, 500)
      }
    },
  })
}

/** Gets and caches an access token from the App Service managed identity endpoint */
function managedIdentityToken(resource: string) {
  let cached: { token: string; expiresAt: number } | undefined

  return async () => {
    if (cached && cached.expiresAt - Date.now() > 5 * 60 * 1000) return cached.token

    const { IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env
    if (!IDENTITY_ENDPOINT || !IDENTITY_HEADER) {
      throw new APIError('Sending email needs the App Service managed identity', 500)
    }
    const res = await fetch(
      `${IDENTITY_ENDPOINT}?api-version=2019-08-01&resource=${encodeURIComponent(resource)}`,
      { headers: { 'X-IDENTITY-HEADER': IDENTITY_HEADER } },
    )
    if (!res.ok) {
      throw new APIError(
        `Error getting a token for email: ${res.status} ${await errorText(res)}`,
        500,
      )
    }
    const data = (await res.json()) as { access_token: string; expires_on: number | string }
    cached = { token: data.access_token, expiresAt: Number(data.expires_on) * 1000 }
    return cached.token
  }
}

export function toGraphMessage(
  message: SendEmailOptions,
  { defaultFromAddress, defaultFromName, defaultReplyTo }: Args,
) {
  const html = message.html?.toString()
  // A reply to the sending mailbox would be discarded, so send it to the default instead
  const replyTo = toRecipients(message.replyTo).filter(
    ({ emailAddress }) => emailAddress.address.toLowerCase() !== defaultFromAddress.toLowerCase(),
  )
  const to = toRecipients(message.to)
  const cc = toRecipients(message.cc)
  const bcc = toRecipients(message.bcc)
  const recipients = to.length + cc.length + bcc.length
  if (recipients > MAX_RECIPIENTS) {
    throw new APIError(
      `An email can go to at most ${MAX_RECIPIENTS} addresses, not ${recipients}`,
      400,
    )
  }
  return {
    // Graph sends as the mailbox in the URL; only the display name can vary
    from: {
      emailAddress: {
        address: defaultFromAddress,
        name: fromName(message.from) || defaultFromName,
      },
    },
    toRecipients: to,
    ccRecipients: cc,
    bccRecipients: bcc,
    replyTo: replyTo.length ? replyTo : toRecipients(defaultReplyTo),
    subject: message.subject ?? '',
    body: html
      ? { contentType: 'HTML', content: html }
      : { contentType: 'Text', content: message.text?.toString() ?? '' },
    attachments: toAttachments(message.attachments),
  }
}

function fromName(from: string | Address | undefined) {
  if (!from) return undefined
  if (typeof from === 'string') return parseAddress(from)?.emailAddress.name
  return from.name
}

export function toRecipients(addresses: Addresses): Recipient[] {
  if (!addresses) return []
  return (Array.isArray(addresses) ? addresses : [addresses]).flatMap((address) =>
    typeof address === 'string'
      ? parseAddressList(address)
      : [
          {
            emailAddress: {
              address: address.address,
              ...(address.name ? { name: address.name } : {}),
            },
          },
        ],
  )
}

/** Splits `Ann <ann@example.org>, bob@example.org`, ignoring commas inside quotes or <> */
function parseAddressList(value: string): Recipient[] {
  const parts: string[] = []
  let current = ''
  let quoted = false
  let bracketed = false
  for (const char of value) {
    if (char === '"') quoted = !quoted
    else if (!quoted && char === '<') bracketed = true
    else if (!quoted && char === '>') bracketed = false

    if (!quoted && !bracketed && (char === ',' || char === ';')) {
      parts.push(current)
      current = ''
    } else {
      current += char
    }
  }
  parts.push(current)
  return parts.map(parseAddress).filter((recipient) => recipient !== undefined)
}

function parseAddress(value: string): Recipient | undefined {
  const trimmed = value.trim()
  if (!trimmed) return undefined
  const match = /^(.*?)\s*<([^<>]+)>$/.exec(trimmed)
  if (!match) return { emailAddress: { address: trimmed } }
  const name = match[1].trim().replace(/^"(.*)"$/, '$1')
  return { emailAddress: { address: match[2].trim(), ...(name ? { name } : {}) } }
}

function toAttachments(attachments: Attachment[] = []) {
  return attachments.map((attachment) => {
    const { content, contentType, filename } = attachment
    if (!filename) throw new APIError('Attachment is missing filename', 400)
    if (typeof content !== 'string' && !Buffer.isBuffer(content)) {
      throw new APIError('Attachment content must be a string or a buffer', 400)
    }
    return {
      '@odata.type': '#microsoft.graph.fileAttachment',
      name: filename,
      ...(contentType ? { contentType } : {}),
      contentBytes:
        typeof content === 'string' && attachment.encoding === 'base64'
          ? content
          : Buffer.from(content).toString('base64'),
    }
  })
}

/** Uses Retry-After when Graph sends it, capped so a request doesn't hang */
function retryDelay(res: Response) {
  const seconds = Number(res.headers.get('retry-after'))
  return Math.min(Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 1000, 10_000)
}

async function errorText(res: Response) {
  const text = await res.text()
  try {
    const { error } = JSON.parse(text) as { error?: { code?: string; message?: string } }
    if (error?.code) return `${error.code} - ${error.message ?? ''}`
  } catch {
    // Not JSON, so return the raw body
  }
  return text
}
