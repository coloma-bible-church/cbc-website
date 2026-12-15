import { isStaging } from '@/utilities/siteEnvironment'

/**
 * Posting to the church's GroupMe group as its bot, with GroupMe's Bots API. Server-side only:
 * anyone who has the bot's id can post as it, so it never leaves the server.
 *
 * The bot has no callback URL, so GroupMe never sends the website what people write in the group
 * (prayer requests among it). Nothing here reads what GroupMe answers beyond its status code.
 */

export const GROUPME_POST_URL = 'https://api.groupme.com/v3/bots/post'
// Gives up on a message GroupMe hasn't answered by then, well before App Service's own timeout
const TIMEOUT_MS = 10_000

/**
 * The bot's id, from the GROUPME_BOT_ID app setting. Undefined until the church sets one up, and
 * always on the staging site, which never gets it anyway: nothing from a test copy may reach the
 * church's group.
 */
export function groupMeBotId(): string | undefined {
  if (isStaging()) return undefined
  return process.env.GROUPME_BOT_ID?.trim() || undefined
}

/** How a post went */
export type Delivery = {
  /**
   * sent: GroupMe took it. failed: GroupMe clearly didn't, so it can be tried again. unknown: no
   * clear answer came back, so the message may have reached the group anyway.
   */
  outcome: 'sent' | 'failed' | 'unknown'
  /** GroupMe's HTTP status, when it wasn't a yes */
  statusCode?: number
  /** What went wrong, for the editor; never anything GroupMe sent back */
  error?: string
}

const MAY_HAVE_ARRIVED = 'so the message may or may not have arrived.'

// How fetch says it never connected to GroupMe at all (no such address, or no way to it), so
// nothing was sent. Every other failure may have come after the message went.
const NEVER_CONNECTED = new Set([
  'ENOTFOUND',
  'EAI_AGAIN',
  'ECONNREFUSED',
  'ENETUNREACH',
  'EHOSTUNREACH',
  'UND_ERR_CONNECT_TIMEOUT',
])

function failedToFetch(err: unknown): Delivery {
  // AbortSignal.timeout's DOMException
  if ((err as { name?: unknown } | null)?.name === 'TimeoutError') {
    return {
      outcome: 'unknown',
      error: `GroupMe didn’t answer within ${TIMEOUT_MS / 1000} seconds, ${MAY_HAVE_ARRIVED}`,
    }
  }
  const code = (err as { cause?: { code?: unknown } } | null)?.cause?.code
  if (typeof code === 'string' && NEVER_CONNECTED.has(code)) {
    return { outcome: 'failed', error: 'The website couldn’t reach GroupMe. Try again later.' }
  }
  return {
    outcome: 'unknown',
    error: `The connection to GroupMe failed before it answered, ${MAY_HAVE_ARRIVED}`,
  }
}

function explainStatus(status: number): Delivery {
  if (status === 400) {
    return {
      outcome: 'failed',
      statusCode: status,
      error:
        'GroupMe didn’t accept the message’s text (HTTP 400). Try shortening it; if a short test ' +
        'message fails too, an admin can check the bot, as “GroupMe announcements” in ' +
        'docs/OPERATIONS.md describes.',
    }
  }
  if (status === 429) {
    return {
      outcome: 'failed',
      statusCode: status,
      error: 'GroupMe is limiting how fast the bot posts (HTTP 429). Wait a few minutes.',
    }
  }
  // GroupMe, or a gateway in front of it, can answer like this after the message went to the group
  if (status >= 500) {
    return {
      outcome: 'unknown',
      statusCode: status,
      error: `GroupMe had a problem of its own (HTTP ${status}), ${MAY_HAVE_ARRIVED}`,
    }
  }
  return {
    outcome: 'failed',
    statusCode: status,
    error:
      `GroupMe turned the message away (HTTP ${status}). The bot may have been deleted or its id ` +
      'changed: an admin can check, as “GroupMe announcements” in docs/OPERATIONS.md describes.',
  }
}

/** Posts one message to the group as the bot. Never from the staging site, whatever it's given. */
export async function sendToGroupMe(botId: string, text: string): Promise<Delivery> {
  if (isStaging()) {
    return {
      outcome: 'failed',
      error: 'This is the staging site, so posting to GroupMe is switched off.',
    }
  }
  let res: Response
  try {
    res = await fetch(GROUPME_POST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ bot_id: botId, text }),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
  } catch (err) {
    return failedToFetch(err)
  }
  // Only the status matters, so the body is thrown away unread
  await res.body?.cancel().catch(() => {})
  // GroupMe answers 202 Accepted
  if (!res.ok) return explainStatus(res.status)
  return { outcome: 'sent' }
}
