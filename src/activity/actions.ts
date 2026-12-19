/**
 * What an activity entry can say happened, as the admin shows it. Kept free of server code, so the
 * admin's own components can use it too.
 */
export const ACTIONS = {
  // Changes to the site's content and settings
  created: 'Created',
  createdDraft: 'Created as a draft',
  createdPublished: 'Created and published',
  updated: 'Updated',
  savedDraft: 'Saved a draft',
  published: 'Published',
  unpublished: 'Unpublished',
  restored: 'Restored an earlier version',
  restoredDraft: 'Restored an earlier version as a draft',
  restoredUnpublished: 'Restored an earlier draft, taking it off the site',
  deleted: 'Deleted',
  messageSent: 'Sent a message',
  // The speaker check: an editor's word that a recording is by its sermon's speaker
  speakerConfirmed: 'Confirmed the speaker',
  speakerUnconfirmed: 'Took back a speaker confirmation',
  // Signing in, which only admins see
  signedIn: 'Signed in',
  signInFailed: 'Failed to sign in',
  lockedOut: 'Locked out after too many wrong passwords',
  resetRequested: 'Asked for a password reset',
  passwordReset: 'Reset the password',
  unlocked: 'Unlocked an account',
} as const

export type Action = keyof typeof ACTIONS

/**
 * Who may read an entry: everyone whose roles read its item in the admin, as well as admins
 * ('editors', the name from before roles combined), or admins only
 */
export type Audience = 'editors' | 'admins'

export const AUDIENCES: { label: string; value: Audience }[] = [
  { label: 'Everyone who can see the item', value: 'editors' },
  { label: 'Admins only', value: 'admins' },
]

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

/**
 * One sentence for an entry, used as its title in the admin and on the dashboard, e.g.
 * "Ann Lee published “Grace Abounds” (Sermon)".
 */
export function summarize({
  action,
  who,
  kind,
  title,
}: {
  action: Action
  who: string
  /** What sort of thing the item is, e.g. "Sermon"; none for a global, such as the header */
  kind?: string | null
  title?: string | null
}): string {
  const item = title ? `“${title}”` : 'an item'
  const what = kind ? `${item} (${kind})` : item
  const account = title || 'an account'
  const sentences: Record<Action, string> = {
    created: `${who} created ${what}`,
    createdDraft: `${who} created ${what} as a draft`,
    createdPublished: `${who} created and published ${what}`,
    updated: `${who} updated ${what}`,
    savedDraft: `${who} saved a draft of ${what}`,
    published: `${who} published ${what}`,
    unpublished: `${who} unpublished ${what}`,
    restored: `${who} restored an earlier version of ${what}`,
    restoredDraft: `${who} restored an earlier version of ${what} as a draft`,
    restoredUnpublished: `${who} restored an earlier draft of ${what}, taking it off the site`,
    deleted: `${who} deleted ${what}`,
    // Only that it was sent: a message's sender and words are a visitor's details
    messageSent: `${who} sent a message from the Contact page`,
    speakerConfirmed: `${who} confirmed the speaker of ${what}`,
    speakerUnconfirmed: `${who} took back the speaker confirmation of ${what}`,
    signedIn: `${who} signed in`,
    signInFailed: title ? `${who} failed to sign in as ${title}` : `${who} failed to sign in`,
    lockedOut: `${account} was locked out after too many wrong passwords`,
    resetRequested: `${who} asked for a password reset for ${account}`,
    passwordReset: `${who} reset their password`,
    unlocked: `${who} unlocked ${account}`,
  }
  return capitalize(sentences[action])
}

/** Where an entry's item is in the admin, or null for an entry about no item */
export function itemPath(
  itemType: unknown,
  docId: unknown,
  globals: { slug: string }[],
): `/${string}` | null {
  if (typeof itemType !== 'string' || !itemType) return null
  if (globals.some(({ slug }) => slug === itemType)) return `/globals/${itemType}`
  if (typeof docId !== 'string' || !docId) return null
  return `/collections/${itemType}/${encodeURIComponent(docId)}`
}
