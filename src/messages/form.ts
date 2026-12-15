/**
 * The Contact page's message form: its fields, the checks a message must pass, and what the page
 * says afterward. No server code, so the form in the browser and the endpoint on the server
 * (./endpoint.ts) check a message the same way.
 */

/** Where the form posts, with or without JavaScript */
export const CONTACT_ENDPOINT = '/api/contact'

/** The page the form is on, and its band's id there */
export const CONTACT_PAGE_PATH = '/contact'
export const FORM_SECTION_ID = 'send-a-message'

/**
 * A field people never see or fill in (it's off the screen and skipped by the keyboard). Spam
 * robots fill in every field, so a message with this filled in is dropped, though it looks sent.
 */
// (Not a name like website or url, which browsers and password managers fill in)
export const HONEYPOT = 'contact_hp_note'

/** The signed time the page was made (./token.ts), so a message sent too soon can be told apart */
export const TOKEN_FIELD = 'token'

/** The visitor's details and message, as the form sends them */
export type MessageFields = { name: string; email: string; phone: string; message: string }
export type FieldName = keyof MessageFields
export type FieldErrors = Partial<Record<FieldName, string>>

/** The fields in the order the form shows them, so the first one with a problem gets the focus */
export const FIELD_NAMES: FieldName[] = ['name', 'email', 'phone', 'message']

/** The longest each may be, in the form and in the Messages collection */
export const MAX_LENGTH: Record<FieldName, number> = {
  name: 100,
  email: 254,
  phone: 40,
  message: 5000,
}

/** Most spam is links. A real message rarely has more than one or two. */
export const MAX_LINKS = 3

const LINK = /(?:https?:\/\/|\bwww\.)\S*/gi

export const linkCount = (text: string) => text.match(LINK)?.length ?? 0

/**
 * The email check Payload's email fields use, so an address the form accepts can be saved. It
 * leaves out commas, semicolons, spaces and angle brackets, so the visitor's address, used as the
 * email's reply-to, is always one address.
 */
const EMAIL =
  /^(?!.*\.\.)[\w!#$%&'*+/=?^`{|}~-](?:[\w!#$%&'*+/=?^`{|}~.-]*[\w!#$%&'*+/=?^`{|}~-])?@[a-z0-9](?:[a-z0-9-]*[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?)*\.[a-z]{2,}$/i

const text = (value: unknown) => (typeof value === 'string' ? value : '')

// Without invisible characters (zero-width spaces and the like), on one line
const oneLine = (value: unknown) =>
  text(value)
    .replace(/\p{Cf}/gu, '')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()

/** A message as it's checked and kept: each detail on one line, the message's own lines kept */
export function readMessage(get: (name: FieldName) => unknown): MessageFields {
  return {
    name: oneLine(get('name')),
    email: oneLine(get('email')),
    phone: oneLine(get('phone')),
    message: text(get('message'))
      .replace(/\r\n?/g, '\n')
      // Control characters, but not line breaks or tabs
      .replace(/[^\P{Cc}\n\t]/gu, '')
      .trim(),
  }
}

const tooLong = (label: string, max: number) =>
  `${label} can be at most ${max.toLocaleString('en-US')} characters.`

/** What's wrong with a message, field by field; empty when it can be sent */
export function checkMessage({ name, email, phone, message }: MessageFields): FieldErrors {
  const errors: FieldErrors = {}

  if (!name) errors.name = 'Enter your name.'
  else if (name.length > MAX_LENGTH.name) errors.name = tooLong('Your name', MAX_LENGTH.name)
  else if (linkCount(name)) errors.name = 'Enter just your name, without a link.'

  if (!email) errors.email = 'Enter your email address, so we can reply.'
  else if (email.length > MAX_LENGTH.email || !EMAIL.test(email)) {
    errors.email = 'Enter your email address like name@example.com.'
  }

  if (phone.length > MAX_LENGTH.phone) errors.phone = tooLong('A phone number', MAX_LENGTH.phone)
  else if (phone && phone.replace(/\D/g, '').length < 7) {
    errors.phone = 'Enter a phone number with its area code, or leave this empty.'
  }

  if (!message) errors.message = 'Write your message.'
  else if (message.length > MAX_LENGTH.message) {
    errors.message = tooLong('A message', MAX_LENGTH.message)
  } else if (linkCount(message) > MAX_LINKS) {
    errors.message = `Include at most ${MAX_LINKS} links.`
  }

  return errors
}

/** How sending went, as the page says it */
export type ResultCode = 'sent' | 'invalid' | 'early' | 'expired' | 'reload' | 'busy' | 'failed'

const CALL_INSTEAD = 'or call or email the church office.'

export const RESULTS: Record<ResultCode, string> = {
  sent: 'Thank you! Your message has been sent. Someone from the church will reply soon.',
  invalid:
    'Please check what you wrote and send it again. We need your name, your email address and ' +
    `your message, with at most ${MAX_LINKS} links. A phone number is optional, with its area code.`,
  early: 'That was quick! Please wait a few seconds, then send your message again.',
  expired: 'This page was open a long time. Please send your message again.',
  reload: 'Something went wrong. Please send your message again.',
  busy: `Too many messages have come from your connection. Please try again in 15 minutes, ${CALL_INSTEAD}`,
  failed: `Sorry, your message couldn’t be sent. Please try again later, ${CALL_INSTEAD}`,
}

/** When the form's JavaScript has marked what's wrong beside each field */
export const CHECK_FIELDS = 'Please check the fields marked below, then send your message again.'

/** When the browser couldn't reach the website at all */
export const OFFLINE = `Your message couldn’t be sent. Check your internet connection and try again, ${CALL_INSTEAD}`

export const isResultCode = (value: unknown): value is ResultCode =>
  typeof value === 'string' && Object.hasOwn(RESULTS, value)

/**
 * Where a browser without JavaScript is sent back to after posting: the page, scrolled to the
 * form, saying how it went. The page only ever shows the fixed wording above, never what the
 * address says.
 */
export function resultPath(code: ResultCode): string {
  const query = code === 'sent' ? 'sent=1' : `error=${code}`
  return `${CONTACT_PAGE_PATH}?${query}#${FORM_SECTION_ID}`
}

/** The result in the page's address, from resultPath, or null */
export function resultFromQuery(
  query: Record<string, string | string[] | undefined>,
): ResultCode | null {
  const first = (value: string | string[] | undefined) => (Array.isArray(value) ? value[0] : value)
  if (first(query.sent) === '1') return 'sent'
  const error = first(query.error)
  return isResultCode(error) && error !== 'sent' ? error : null
}

/** Whether a request came from the form's JavaScript, which reads the answer itself */
export const wantsJson = (headers: Headers) =>
  (headers.get('accept') ?? '').includes('application/json')
