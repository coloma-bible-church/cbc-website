import type { Payload } from 'payload'

import type { MessageFields } from './form'

/**
 * Where each message is emailed unless an admin chose another address in Site settings ("Contact
 * form messages go to"). Every message is kept under Messages in the admin too.
 */
export const DEFAULT_MESSAGE_RECIPIENT = 'info@colomabible.org'

/** The address in Site settings, or the default when it's empty or can't be read */
export async function messageRecipient(payload: Payload): Promise<string> {
  try {
    const settings = await payload.findGlobal({
      slug: 'site-settings',
      depth: 0,
      select: { contactFormRecipient: true },
    })
    return settings?.contactFormRecipient?.trim() || DEFAULT_MESSAGE_RECIPIENT
  } catch (err) {
    payload.logger.warn({ err, msg: "Couldn't read where messages go; sending to the default" })
    return DEFAULT_MESSAGE_RECIPIENT
  }
}

const escapeHTML = (text: string) => text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`)

/**
 * The email that brings a message to the church: from the website's mailbox, but answered by
 * replying, which goes to the visitor (the endpoint sets the reply-to). Everything the visitor
 * typed is escaped in the HTML, so it shows as they typed it and can't add links or images.
 */
export function messageEmail(message: MessageFields, adminLink: string) {
  const { name, email, phone } = message
  const details: [string, string][] = [
    ['Name', name],
    ['Email', email],
    ...(phone ? [['Phone', phone] as [string, string]] : []),
  ]
  const intro = `${name} sent this message from the Contact page on the website.`
  const footer = [
    `Reply to this email to answer: your reply goes to ${email}.`,
    'The message is also kept on the website, under Messages, where you can tick Replied once ' +
      'someone has answered:',
  ]

  const text = [
    intro,
    '',
    ...details.map(([label, value]) => `${label}: ${value}`),
    '',
    message.message,
    '',
    '—',
    footer[0],
    `${footer[1]} ${adminLink}`,
  ].join('\n')

  const cell = 'padding:0 12px 4px 0;vertical-align:top'
  const html = [
    `<p>${escapeHTML(intro)}</p>`,
    '<table role="presentation" cellpadding="0" cellspacing="0">',
    ...details.map(
      ([label, value]) =>
        `<tr><td style="${cell};font-weight:bold">${label}</td><td style="${cell}">${
          label === 'Email'
            ? `<a href="mailto:${escapeHTML(value)}">${escapeHTML(value)}</a>`
            : escapeHTML(value)
        }</td></tr>`,
    ),
    '</table>',
    `<p style="margin:16px 0;padding:12px 16px;border-left:4px solid #ca7015">${escapeHTML(
      message.message,
    ).replace(/\n/g, '<br>')}</p>`,
    `<p style="color:#555">${escapeHTML(footer[0])}<br>${escapeHTML(footer[1])} ` +
      `<a href="${escapeHTML(adminLink)}">open it in the admin</a>.</p>`,
  ].join('\n')

  return { subject: `Website message from ${name}`, text, html }
}
