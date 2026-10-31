import { Forbidden, type Endpoint, type PayloadRequest } from 'payload'

import { isEditorOrAdmin } from '@/access/editors'
import { checkAnnouncement, summarize } from '@/groupme/announcement'
import { groupMeBotId, sendToGroupMe } from '@/groupme/bot'
import type { GroupMePost } from '@/payload-types'

// The same text posted again within this long is taken for a double post
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000

export const NOT_SET_UP =
  'GroupMe isn’t set up yet, so there’s no bot to post as. An admin can set it up as ' +
  '“GroupMe announcements” in docs/OPERATIONS.md describes.'

// One announcement at a time, so each duplicate check sees the post before it. The site runs on
// one App Service instance.
let queue: Promise<unknown> = Promise.resolve()
function oneAtATime<T>(task: () => Promise<T>): Promise<T> {
  const result = queue.then(task)
  queue = result.catch(() => undefined)
  return result
}

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/** A recent post of the same text that reached, or may have reached, the group */
async function earlierPost(req: PayloadRequest, text: string) {
  const since = new Date(Date.now() - DUPLICATE_WINDOW_MS).toISOString()
  const { docs } = await req.payload.find({
    collection: 'groupme-posts',
    where: {
      and: [
        { text: { equals: text } },
        { createdAt: { greater_than: since } },
        // One GroupMe didn't take can be tried again straight away
        { outcome: { in: ['sending', 'sent'] } },
      ],
    },
    depth: 0,
    limit: 1,
    pagination: false,
    req,
  })
  return docs[0]
}

function alreadyPosted(post: GroupMePost): string {
  const minutes = Math.floor((Date.now() - Date.parse(post.createdAt)) / 60_000)
  const when = minutes < 1 ? 'less than a minute ago' : `${plural(minutes, 'minute')} ago`
  const again =
    `The same text can be posted again ${DUPLICATE_WINDOW_MS / 60_000} minutes after the first ` +
    'time, so the group doesn’t get it twice by mistake.'
  if (post.outcome === 'sending') {
    return `This announcement started posting to GroupMe ${when}, and the website doesn’t know whether it got there. Check the group. ${again}`
  }
  return `This announcement was posted to GroupMe ${when}. ${again}`
}

/**
 * POST /api/groupme-posts/post with { text }: posts an announcement to the church's GroupMe group
 * as the bot, as one message, and records what happened. The bot's id stays on the server; the
 * answer says only how it went.
 */
export const postToGroupMeEndpoint: Endpoint = {
  path: '/post',
  method: 'post',
  handler: async (req) => {
    const { user } = req
    if (!user || !isEditorOrAdmin(user)) throw new Forbidden(req.t)
    const botId = groupMeBotId()
    if (!botId) return Response.json({ message: NOT_SET_UP }, { status: 503 })

    const body: { text?: unknown } = (await req.json?.().catch(() => undefined)) ?? {}
    const { text, error } = checkAnnouncement(typeof body.text === 'string' ? body.text : '')
    if (error) return Response.json({ message: error }, { status: 400 })

    return oneAtATime(async () => {
      const earlier = await earlierPost(req, text)
      if (earlier) return Response.json({ message: alreadyPosted(earlier) }, { status: 409 })

      // Recorded before posting, so a second try can't slip past the check above meanwhile
      const post = await req.payload.create({
        collection: 'groupme-posts',
        data: { text, summary: summarize(text), outcome: 'sending', postedBy: user.id },
        depth: 0,
        req,
      })
      const delivery = await sendToGroupMe(botId, text)
      const outcome = delivery.error ? 'failed' : 'sent'
      try {
        await req.payload.update({
          collection: 'groupme-posts',
          id: post.id,
          data: {
            outcome,
            statusCode: delivery.statusCode ?? null,
            error: delivery.error ?? null,
          },
          depth: 0,
          req,
        })
      } catch (err) {
        // The editor still needs to hear how the post went
        req.payload.logger.error({ err, msg: `Could not record how GroupMe post ${post.id} went` })
      }

      const result = { id: post.id, outcome }
      if (!delivery.error) {
        req.payload.logger.info({ msg: 'Posted to GroupMe', post: post.id })
        return Response.json({ message: 'Posted to GroupMe.', post: result })
      }

      req.payload.logger.warn({
        msg: 'GroupMe didn’t take an announcement',
        post: post.id,
        statusCode: delivery.statusCode,
      })
      // Without a status, GroupMe may never have seen it, or may have posted it without answering
      const notPosted = delivery.statusCode ? 'It wasn’t posted. ' : ''
      return Response.json({ message: notPosted + delivery.error, post: result }, { status: 502 })
    })
  },
}
