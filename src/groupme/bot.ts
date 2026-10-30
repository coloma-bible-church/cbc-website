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
// Between the messages of a long announcement, so they arrive one at a time and in order
export const PAUSE_MS = 1000

/** The bot's id, from the GROUPME_BOT_ID app setting. Undefined until the church sets one up. */
export function groupMeBotId(): string | undefined {
  return process.env.GROUPME_BOT_ID?.trim() || undefined
}

export type Delivery = {
  /** How many messages GroupMe took, from the first */
  sent: number
  /** GroupMe's HTTP status when it turned a message away */
  statusCode?: number
  /** What went wrong, for the editor; never anything GroupMe sent back */
  error?: string
}

function explainStatus(status: number): string {
  if (status === 429) {
    return 'GroupMe is limiting how fast the bot posts (HTTP 429). Wait a few minutes.'
  }
  if (status >= 500) return `GroupMe had a problem of its own (HTTP ${status}). Try again later.`
  return (
    `GroupMe turned the message away (HTTP ${status}). The bot may have been deleted or its id ` +
    'changed: an admin can check, as “GroupMe announcements” in docs/OPERATIONS.md describes.'
  )
}

/**
 * Posts each message in turn, stopping at the first GroupMe doesn't take, so the group never
 * gets the end of an announcement without its start.
 */
export async function sendToGroupMe(
  botId: string,
  messages: string[],
  { pauseMs = PAUSE_MS } = {},
): Promise<Delivery> {
  for (const [sent, text] of messages.entries()) {
    if (sent > 0 && pauseMs > 0) await new Promise((resolve) => setTimeout(resolve, pauseMs))
    let res: Response
    try {
      res = await fetch(GROUPME_POST_URL, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ bot_id: botId, text }),
        signal: AbortSignal.timeout(TIMEOUT_MS),
      })
    } catch (err) {
      // AbortSignal.timeout's DOMException
      const timedOut = (err as { name?: unknown } | null)?.name === 'TimeoutError'
      return {
        sent,
        error: timedOut
          ? 'GroupMe didn’t answer within 10 seconds, so a message may or may not have arrived. ' +
            'Check the group before trying again.'
          : 'The website couldn’t reach GroupMe. Try again later.',
      }
    }
    // Only the status matters, so the body is thrown away unread
    await res.body?.cancel().catch(() => {})
    // GroupMe answers 202 Accepted
    if (!res.ok) return { sent, statusCode: res.status, error: explainStatus(res.status) }
  }
  return { sent: messages.length }
}
