import { Forbidden, type Endpoint, type PayloadRequest } from 'payload'

import { canEdit } from '@/access/roles'
import { checkAnnouncement, summarize } from '@/groupme/announcement'
import { groupMeBotId, sendToGroupMe } from '@/groupme/bot'
import type { GroupMePost } from '@/payload-types'
import { isStaging } from '@/utilities/siteEnvironment'

// The same text posted again within this long is taken for a double post
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000
const WINDOW_MINUTES = DUPLICATE_WINDOW_MS / 60_000

export const NOT_SET_UP =
  'GroupMe isn’t set up yet, so there’s no bot to post as. An admin can set it up as ' +
  '“GroupMe announcements” in docs/OPERATIONS.md describes.'

export const OFF_ON_STAGING =
  'This is the staging site, so posting to GroupMe is switched off: nothing written here ' +
  'reaches the church’s group.'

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
        // Only one GroupMe clearly turned away can be tried again straight away: one still posting,
        // or that got no clear answer, may be in the group already
        { outcome: { in: ['sending', 'sent', 'unknown'] } },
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
    `The same text can be posted again ${WINDOW_MINUTES} minutes after the first time, so the ` +
    'group doesn’t get it twice by mistake.'
  if (post.outcome === 'sent') return `This announcement was posted to GroupMe ${when}. ${again}`
  return `This announcement started posting to GroupMe ${when}, and the website doesn’t know whether it got there. Check the group. ${again}`
}

/**
 * POST /api/groupme-posts/post with { text }: posts an announcement to the church's GroupMe group
 * as the bot, as one message signed with the poster's name, and records what happened. The bot's
 * id stays on the server; the answer says only how it went.
 */
export const postToGroupMeEndpoint: Endpoint = {
  path: '/post',
  method: 'post',
  handler: async (req) => {
    const { user } = req
    // Office, and admins: whose roles look after the posts (src/access/roles.ts)
    if (!user || !canEdit(user, 'groupme-posts')) throw new Forbidden(req.t)
    const botId = groupMeBotId()
    if (!botId) {
      return Response.json({ message: isStaging() ? OFF_ON_STAGING : NOT_SET_UP }, { status: 503 })
    }

    const body: { text?: unknown } = (await req.json?.().catch(() => undefined)) ?? {}
    const {
      text,
      message: signed,
      error,
    } = checkAnnouncement(typeof body.text === 'string' ? body.text : '', user.name)
    if (error) return Response.json({ message: error }, { status: 400 })

    return oneAtATime(async () => {
      const earlier = await earlierPost(req, text)
      if (earlier) return Response.json({ message: alreadyPosted(earlier) }, { status: 409 })

      // Recorded before posting, so a second try can't slip past the check above meanwhile. The
      // record keeps the announcement as written; who signed it is who posted it.
      const post = await req.payload.create({
        collection: 'groupme-posts',
        data: { text, summary: summarize(text), outcome: 'sending', postedBy: user.id },
        depth: 0,
        req,
      })
      const delivery = await sendToGroupMe(botId, signed)
      const { outcome } = delivery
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
        // The editor still needs to hear how the post went. The record stays "posting", which
        // still keeps the same text from going out twice.
        req.payload.logger.error({ err, msg: `Could not record how GroupMe post ${post.id} went` })
      }

      const result = { id: post.id, outcome }
      if (outcome === 'sent') {
        req.payload.logger.info({ msg: 'Posted to GroupMe', post: post.id })
        return Response.json({ message: 'Posted to GroupMe.', post: result })
      }

      const statusCode = delivery.statusCode
      if (outcome === 'failed') {
        req.payload.logger.warn({
          msg: 'GroupMe didn’t take an announcement',
          post: post.id,
          statusCode,
        })
        return Response.json(
          { message: `It wasn’t posted. ${delivery.error}`, post: result },
          { status: 502 },
        )
      }

      req.payload.logger.warn({
        msg: 'GroupMe didn’t say whether it took an announcement',
        post: post.id,
        statusCode,
      })
      const message =
        `${delivery.error} Check the group. If it isn’t there, it can be posted again ` +
        `${WINDOW_MINUTES} minutes after this try: until then the website takes the same text ` +
        'for a double post.'
      return Response.json({ message, post: result }, { status: 502 })
    })
  },
}
