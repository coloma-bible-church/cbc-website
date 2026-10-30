import { ValidationError, type CollectionBeforeChangeHook } from 'payload'

import type { Bulletin } from '@/payload-types'

// The website never holds prayer requests: they name people and their troubles, and stay on paper.
// These words mark one, or a list of them, pasted in with the rest of the printed bulletin. A
// heading or sermon title can say "pray for" too, so only the announcements and the note are
// checked: that's where a request would go.
const PRAYER_REQUEST = /\bprayer\s+(?:requests?|lists?|chain)\b|\bpray(?:ing)?\s+for\b/i

export const PRAYER_REQUEST_MESSAGE =
  'Prayer requests don’t go on the website. Leave them on the printed bulletin.'

export const mentionsPrayerRequest = (text: string | null | undefined) =>
  PRAYER_REQUEST.test(text ?? '')

/**
 * Turns away a bulletin whose announcements or note look like prayer requests. Runs on drafts too,
 * which Payload doesn't validate: a draft is stored all the same.
 */
export const refusePrayerRequests: CollectionBeforeChangeHook<Bulletin> = ({ data, req }) => {
  const fields: { path: string; label: string; text?: string | null }[] = [
    { path: 'note', label: 'Note', text: data.note },
    ...(data.announcements ?? []).flatMap((announcement, index) => [
      { path: `announcements.${index}.title`, label: 'Title', text: announcement.title },
      { path: `announcements.${index}.text`, label: 'Text', text: announcement.text },
    ]),
  ]
  const errors = fields
    .filter(({ text }) => mentionsPrayerRequest(text))
    .map(({ path, label }) => ({ path, label, message: PRAYER_REQUEST_MESSAGE }))
  if (errors.length) {
    throw new ValidationError({ collection: 'bulletins', errors, req }, req.t)
  }
  return data
}
