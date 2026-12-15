import { createHmac, timingSafeEqual } from 'node:crypto'

/**
 * The form carries the time its page was made, signed with the site's secret (PAYLOAD_SECRET,
 * through payload.secret), so nobody can make up one of their own. A person takes more than a few
 * seconds to fill the form in; a spam robot posting as soon as it has the page doesn't, and one
 * posting without the page at all has no token.
 */
export const MIN_FILL_SECONDS = 3

/** A page left open longer than this has to be sent again, so a token can't be kept and reused */
export const TOKEN_LIFETIME_HOURS = 24

export type TokenCheck = 'ok' | 'early' | 'expired' | 'invalid'

// "contact-form" keeps these signatures apart from anything else signed with the same secret
const sign = (issued: number, secret: string) =>
  createHmac('sha256', secret).update(`contact-form ${issued}`).digest('base64url')

/** A token for a page made now: the time in milliseconds, a dot, and its signature */
export function formToken(secret: string, now = Date.now()): string {
  return `${now}.${sign(now, secret)}`
}

/** Whether a token is one the site made, long enough ago and not too long ago */
export function checkFormToken(token: unknown, secret: string, now = Date.now()): TokenCheck {
  const match = typeof token === 'string' ? /^(\d{1,15})\.([\w-]{43})$/.exec(token) : null
  if (!match) return 'invalid'
  const issued = Number(match[1])
  const expected = Buffer.from(sign(issued, secret))
  const given = Buffer.from(match[2])
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return 'invalid'
  const age = now - issued
  if (age < MIN_FILL_SECONDS * 1000) return 'early'
  if (age > TOKEN_LIFETIME_HOURS * 60 * 60 * 1000) return 'expired'
  return 'ok'
}
