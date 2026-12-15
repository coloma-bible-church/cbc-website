import type { Endpoint, PayloadRequest } from 'payload'

import { SKIP_ACTIVITY } from '@/activity/context'
import { getServerSideURL } from '@/utilities/getURL'
import { messageEmail, messageRecipient } from './email'
import {
  CONTACT_ENDPOINT,
  CONTACT_PAGE_PATH,
  checkMessage,
  type FieldErrors,
  HONEYPOT,
  type MessageFields,
  readMessage,
  RESULTS,
  type ResultCode,
  resultPath,
  TOKEN_FIELD,
  wantsJson,
} from './form'
import { checkFormToken, formToken } from './token'

// A message at its longest, sent as a form, with room to spare: every character that isn't plain
// ASCII takes several bytes, each written as %XX
const MAX_BODY_BYTES = 100_000

type Answer = { status?: number; errors?: FieldErrors; token?: string }

/**
 * How it went. The form's JavaScript gets the page's wording as JSON (and a new token when it
 * needs one); a browser without JavaScript is sent back to the page, which says it.
 */
function answer(json: boolean, code: ResultCode, { status, errors, token }: Answer = {}) {
  if (!json) {
    return new Response(null, { status: 303, headers: { Location: resultPath(code) } })
  }
  const ok = code === 'sent'
  return Response.json(
    { ok, code, message: RESULTS[code], ...(errors && { errors }), ...(token && { token }) },
    { status: ok ? 200 : (status ?? 400), headers: { 'Cache-Control': 'no-store' } },
  )
}

/**
 * What's safe to log about an error. A database error's message and parameters hold everything the
 * visitor wrote, and logs can't be cleared, so only its kind and the database's code are kept.
 */
function safeError(err: unknown) {
  const { name, code, cause } = (err ?? {}) as {
    name?: string
    code?: unknown
    cause?: { code?: unknown }
  }
  return { errorName: name, errorCode: String(cause?.code ?? code ?? '') || undefined }
}

/** Whether the browser says another website sent this (a browser that says nothing is let through) */
function fromAnotherSite(req: PayloadRequest) {
  if (req.headers.get('sec-fetch-site') === 'cross-site') return true
  const origin = req.headers.get('origin')
  return Boolean(origin && !(req.payload.config.csrf ?? []).includes(origin))
}

/** The fields as sent, as a form (the page's way) or as JSON; null for anything else */
function readFields(type: string, body: string): Record<string, unknown> | null {
  if (type.startsWith('application/x-www-form-urlencoded')) {
    return Object.fromEntries(new URLSearchParams(body))
  }
  if (type.startsWith('application/json')) {
    try {
      const data: unknown = JSON.parse(body)
      if (data && typeof data === 'object' && !Array.isArray(data)) {
        return data as Record<string, unknown>
      }
    } catch {
      // Not JSON after all: answered like anything else the form doesn't send
    }
  }
  return null
}

/**
 * Emails a saved message to the church, with the visitor as the reply-to, and notes that it went.
 * A failure is only logged: the message is saved, and staff can read it under Messages.
 */
async function emailMessage(req: PayloadRequest, id: number, message: MessageFields) {
  const { payload } = req
  try {
    const adminLink = `${getServerSideURL()}${payload.config.routes.admin}/collections/messages/${id}`
    await payload.sendEmail({
      to: await messageRecipient(payload),
      // One address, which checkMessage made sure of, so it can't add recipients
      replyTo: { name: message.name, address: message.email },
      ...messageEmail(message, adminLink),
    })
  } catch (err) {
    payload.logger.error({
      ...safeError(err),
      msg: `Couldn't email message ${id} from the Contact page. It's saved under Messages.`,
    })
    return
  }
  try {
    await payload.update({
      collection: 'messages',
      id,
      data: { emailed: true },
      depth: 0,
      // The site noting its own email, not a change anyone made
      context: { [SKIP_ACTIVITY]: true },
    })
  } catch (err) {
    payload.logger.warn({ ...safeError(err), msg: `Couldn't note that message ${id} was emailed` })
  }
}

/**
 * POST /api/contact: the Contact page's message form, for anyone. Checks the message the way the
 * form does (./form.ts), and that it wasn't sent by a robot: the hidden field (HONEYPOT) is empty,
 * and the page's signed time (./token.ts) is real, a few seconds old and under a day old. The proxy
 * (src/proxy.ts) limits how many each address may send. Then saves it under Messages and emails
 * it to the church. A message with the hidden field filled in is dropped, though the answer is the
 * same as for one that was sent, so a robot can't tell.
 *
 * Nobody is signed in to send one, so there's nothing for a forged request to act as (Payload's
 * csrf setting only guards signed-in requests); the form posts to the site itself, as the CSP's
 * form-action 'self' needs.
 */
export const contactEndpoint: Endpoint = {
  path: CONTACT_ENDPOINT.replace(/^\/api/, ''),
  method: 'post',
  handler: async (req) => {
    const { payload } = req
    const json = wantsJson(req.headers)
    // Only the site's own pages send messages, so one address's limit can't be spread over many
    if (fromAnotherSite(req)) return answer(json, 'reload', { status: 403 })
    // Turned away unread when the browser says it's too big, and once read when it didn't say
    const tooBig = () => answer(json, 'invalid', { status: 413 })
    if (Number(req.headers.get('content-length')) > MAX_BODY_BYTES) return tooBig()
    const body = await req.text?.().catch(() => '')
    if (body && body.length > MAX_BODY_BYTES) return tooBig()
    const fields = readFields(req.headers.get('content-type') ?? '', body ?? '')
    if (!fields) return answer(json, 'invalid', { status: 415 })

    if (fields[HONEYPOT]) {
      payload.logger.info({
        msg: 'Dropped a message from the Contact page: its hidden field was filled in, as only robots do',
      })
      return answer(json, 'sent')
    }

    const timing = checkFormToken(fields[TOKEN_FIELD], payload.secret)
    if (timing === 'early') return answer(json, 'early')
    if (timing !== 'ok') {
      // A new token lets the same page send again
      return answer(json, timing === 'expired' ? 'expired' : 'reload', {
        token: formToken(payload.secret),
      })
    }

    const message = readMessage((name) => fields[name])
    const errors = checkMessage(message)
    if (Object.keys(errors).length) return answer(json, 'invalid', { errors })

    let id: number
    try {
      ;({ id } = await payload.create({
        collection: 'messages',
        data: { ...message, phone: message.phone || null, page: CONTACT_PAGE_PATH },
        depth: 0,
        overrideAccess: true,
        req,
      }))
    } catch (err) {
      payload.logger.error({
        ...safeError(err),
        msg: "Couldn't save a message from the Contact page",
      })
      return answer(json, 'failed', { status: 500 })
    }
    payload.logger.info({ msg: `Saved message ${id} from the Contact page` })

    await emailMessage(req, id, message)
    return answer(json, 'sent')
  },
}
