import { AsyncLocalStorage } from 'node:async_hooks'
import type { Payload, PayloadRequest } from 'payload'

import { type Action, type Audience, summarize } from './actions'
import { ACTIVITY_ACTOR, SKIP_ACTIVITY } from './context'

export const ACTIVITY_SLUG = 'activity'

type ID = number | string

export type Entry = {
  action: Action
  audience: Audience
  who: string
  /** The account that did it, when someone was signed in */
  user?: ID | null
  /** The collection or global the item is in */
  itemType?: string | null
  /** What sort of thing the item is ("Sermon"), for the summary */
  kind?: string | null
  docId?: ID | null
  /** The item's title at the time */
  title?: string | null
  changedFields?: string[]
  detail?: string | null
  /** The email typed when signing in failed */
  email?: string | null
}

// Long enough for any real title or email address, short enough that nobody can fill the log
const MAX_TEXT = 200
// A name and an email together stay under MAX_TEXT, so a long name can't push the email (which
// tells accounts apart) off the end
const MAX_NAME = 60
const MAX_EMAIL = 120

// Invisible characters (zero-width spaces and the like) are taken out, so they can't pad a name
const clip = (text: string | null | undefined, max = MAX_TEXT) => {
  const clean = text
    ?.replace(/\p{Cf}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
  return clean ? (clean.length > max ? `${clean.slice(0, max - 1)}…` : clean) : null
}

type Person = { name?: string | null; email?: string | null } | null | undefined

/** An account as the log names it: its name, or its email if it hasn't been given one */
export const nameOf = (user: Person) =>
  clip(user?.name, MAX_NAME) ?? clip(user?.email, MAX_EMAIL) ?? 'someone'

/** A name and an email, or whichever an account has */
function nameAndEmail(user: Person): [string] | [string, string] {
  const name = clip(user?.name, MAX_NAME)
  const email = clip(user?.email, MAX_EMAIL)
  return name && email && name.toLowerCase() !== email.toLowerCase()
    ? [name, email]
    : [name ?? email ?? 'someone']
}

/**
 * The person who did something, as the log names them: their name and email, "Ann Lee
 * (ann@example.com)". Anyone can give their account any name, another editor's included, but no
 * two accounts have the same email.
 */
export const personOf = (user: Person) => {
  const [name, email] = nameAndEmail(user)
  return email ? `${name} (${email})` : name
}

// The background job running now, if any (see attributeJobs)
const jobRuns = new AsyncLocalStorage<string>()
const wrapped = new WeakSet<object>()

/** What the log calls Payload's scheduled-publishing job, and what runningJob gives while it runs */
export const SCHEDULED_PUBLISHING = 'scheduled publishing'

/** The background job running now, as the log names it, or undefined outside one */
export const runningJob = () => jobRuns.getStore()

/**
 * Makes changes made by Payload's background jobs, such as scheduled publishing, say so. The job
 * saves as whoever scheduled it, and with no sign of being a job, so each task's handler runs with
 * a note of the job, which outlives every await inside it. Called once Payload has started: the
 * scheduled-publishing task is only added to the config after the plugins have run.
 */
export function attributeJobs(payload: Payload) {
  for (const task of payload.config.jobs?.tasks ?? []) {
    const { handler } = task
    if (typeof handler !== 'function' || wrapped.has(task)) continue
    const job =
      task.slug === 'schedulePublish'
        ? SCHEDULED_PUBLISHING
        : task.label
          ? `the ${task.label}`
          : `the ${task.slug} job`
    task.handler = ((args: Parameters<typeof handler>[0]) =>
      jobRuns.run(job, () => handler(args))) as typeof handler
    wrapped.add(task)
  }
}

/** In req.context once a request is deleting the signed-in person's own account */
export const OWN_ACCOUNT_DELETED = 'activity:ownAccountDeleted'

/**
 * Who made a change, for the log: a background job (and whoever set it up), else the signed-in
 * person, a script that named itself (ACTIVITY_ACTOR), a visitor using the Contact page's form, or
 * the site itself. The entry links to the signed-in person's account too, unless the request is
 * deleting it: then it only names them (see recordActivity).
 */
export function actorOf(
  req: PayloadRequest,
  { visitor = false }: { visitor?: boolean } = {},
): { who: string; user: ID | null } {
  const job = runningJob()
  const user = req.user && !req.context[OWN_ACCOUNT_DELETED] ? req.user.id : null
  if (job) {
    return { who: req.user ? `${job} (set up by ${nameAndEmail(req.user).join(', ')})` : job, user }
  }
  if (req.user) return { who: personOf(req.user), user }
  const script = req.context[ACTIVITY_ACTOR]
  if (typeof script === 'string' && script.trim()) return { who: clip(script)!, user: null }
  if (visitor) return { who: 'a visitor', user: null }
  // Through the API without signing in, e.g. making the site's first account
  return { who: req.payloadAPI === 'local' ? 'the system' : 'someone not signed in', user: null }
}

/** Whether a script asked to leave its changes out of the log */
export const skipped = (req: PayloadRequest) => req.context[SKIP_ACTIVITY] === true

// How long a save waits for its entry when the entry can't be part of the save's transaction
export const UNJOINED_WAIT_MS = 1_500

const failed = (req: PayloadRequest, entry: Entry, err: unknown) =>
  req.payload.logger.warn({
    err,
    msg: `Couldn't add to the activity log: ${entry.action} ${entry.itemType ?? ''} ${entry.docId ?? ''}`,
  })

/**
 * Adds an entry to the activity log. Never throws: the log must not stop or undo what it records,
 * so a failure is only logged.
 *
 * Written straight to the database, not through the Local API: a create that fails there rolls
 * back the request's whole transaction, which would undo the change being recorded. In the
 * request's transaction when it has one (SQLite, PostgreSQL), so the entry goes if the change is
 * rolled back. Without one it can't be: the change is saved already. A database that throttles a
 * write may retry it for up to a minute, which the person saving would spend waiting, so the save
 * waits a moment for its entry, then finishes while the entry is still being written.
 *
 * On PostgreSQL, though, catching a failure doesn't keep the change: a statement that fails aborts
 * the whole transaction, and the commit that follows quietly rolls it all back, while the person
 * is told it worked. So an entry must never fail there for a reason that can be foreseen, such as
 * linking to a row the same transaction removed: the account of someone deleting their own (see
 * noteOwnAccountDeleted).
 */
export async function recordActivity(req: PayloadRequest, entry: Entry): Promise<void> {
  let write: Promise<void>
  try {
    const now = new Date().toISOString()
    const who = clip(entry.who) ?? 'someone'
    const title = clip(entry.title)
    write = req.payload.db
      .create({
        collection: ACTIVITY_SLUG,
        data: {
          createdAt: now,
          updatedAt: now,
          summary: clip(summarize({ action: entry.action, who, kind: entry.kind, title })),
          who,
          user: entry.user ?? null,
          action: entry.action,
          itemType: entry.itemType ?? null,
          docId: entry.docId == null ? null : String(entry.docId),
          title,
          changedFields: entry.changedFields ?? [],
          detail: clip(entry.detail),
          email: clip(entry.email),
          audience: entry.audience,
        },
        req,
        returning: false,
      })
      .then(
        () => undefined,
        (err: unknown) => failed(req, entry, err),
      )
  } catch (err) {
    failed(req, entry, err)
    return
  }
  if (req.transactionID) return write
  let timer: ReturnType<typeof setTimeout> | undefined
  await Promise.race([
    write,
    new Promise<void>((resolve) => {
      timer = setTimeout(resolve, UNJOINED_WAIT_MS)
    }),
  ])
  clearTimeout(timer)
}
