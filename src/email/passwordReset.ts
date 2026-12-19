import type { SendEmailOptions } from 'payload'

import { getServerSideURL } from '@/utilities/getURL'

/**
 * The password-reset email, which "Forgot password?" on the admin's sign-in page sends (the Users
 * collection's auth.forgotPassword). Here so the staging site can tell it from every other email,
 * which it never sends (src/email/adapter.ts).
 */
export const PASSWORD_RESET_SUBJECT = 'Reset your Coloma Bible Church website password'

export function passwordResetHTML(token: string | undefined): string {
  const url = `${getServerSideURL()}/admin/reset/${token}`
  return `<p>A password reset was requested for your website account.</p><p><a href="${url}">${url}</a></p><p>If this wasn't you, you can ignore this email.</p>`
}

// Payload's reset tokens are random bytes, in hex
const TOKEN = /\/admin\/reset\/([0-9a-f]+)"/

/**
 * Whether an email is exactly a password-reset email as Payload sends it: that subject, that
 * message with nothing in it but a token, to one address. Anything else that could hold words of
 * its own (a form's email, a Contact page message, an attachment, a second recipient) isn't.
 */
export function isPasswordReset(message: SendEmailOptions): boolean {
  const html = typeof message.html === 'string' ? message.html : undefined
  const token = html && TOKEN.exec(html)?.[1]
  const to = [message.to].flat().filter(Boolean)
  return Boolean(
    token &&
    message.subject === PASSWORD_RESET_SUBJECT &&
    html === passwordResetHTML(token) &&
    !message.text &&
    to.length === 1 &&
    typeof to[0] === 'string' &&
    !/[,;<]/.test(to[0]) &&
    [message.cc, message.bcc].flat().filter(Boolean).length === 0 &&
    !message.attachments?.length,
  )
}
