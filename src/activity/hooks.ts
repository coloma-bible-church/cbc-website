import {
  AuthenticationError,
  type CollectionAfterChangeHook,
  type CollectionAfterDeleteHook,
  type CollectionAfterErrorHook,
  type CollectionAfterForgotPasswordHook,
  type CollectionAfterLoginHook,
  type CollectionAfterOperationHook,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  type CollectionSlug,
  type GlobalAfterChangeHook,
  type GlobalBeforeOperationHook,
  LockedAuth,
  type PayloadRequest,
  type SanitizedCollectionConfig,
  type SanitizedGlobalConfig,
} from 'payload'

import type { Action, Audience } from './actions'
import { changedFields, fileChanged } from './changes'
import {
  actorOf,
  type Entry,
  nameOf,
  OWN_ACCOUNT_DELETED,
  personOf,
  recordActivity,
  skipped,
} from './record'

type ID = number | string
type Doc = Record<string, unknown> & { id?: ID }

/** How a collection's or global's entries are filed */
export type ItemType = {
  slug: string
  /** What one of its items is called, e.g. "Sermon"; none for a global */
  kind: string | null
  /** Who may read its entries */
  audience: Audience
}

const hasDrafts = (config: SanitizedCollectionConfig | SanitizedGlobalConfig) =>
  Boolean(config.versions && config.versions.drafts)

const warn = (req: PayloadRequest, err: unknown, what: string) =>
  req.payload.logger.warn({ err, msg: `Activity log: couldn't ${what}` })

// ---------------------------------------------------------------------------------------------
// Saving: what kind of save it was, noted on the way in and read on the way out
// ---------------------------------------------------------------------------------------------

// Notes in req.context, by collection and document: "new" for a create, "many" for a bulk update,
// "restore" while restoring a version
const pendingKey = (slug: string, id: ID | undefined) => `activity:${slug}:${id}`

type Pending = { draft?: boolean; autosave?: boolean }

type Restoring = {
  /** Restore as draft: the version becomes the latest draft, and the site is left as it was */
  draft?: boolean
  /** Whether the site showed the document until a draft version was restored over it */
  wasPublished?: boolean
}

/**
 * Notes whether a save is a draft or an autosave. Only the operation is told: the hooks that see
 * the document aren't, and saving a draft of a published sermon looks the same to them as
 * unpublishing it.
 */
export const notePending: CollectionBeforeOperationHook = ({
  args,
  collection,
  operation,
  req,
}) => {
  if (skipped(req)) return args
  const { id, draft, autosave } = args as { id?: ID; draft?: boolean; autosave?: boolean }
  if (operation === 'create' || operation === 'update') {
    const key = pendingKey(collection.slug, operation === 'create' ? 'new' : (id ?? 'many'))
    req.context[key] = { draft: Boolean(draft), autosave: Boolean(autosave) } satisfies Pending
  } else if (operation === 'restoreVersion') {
    req.context[pendingKey(collection.slug, 'restore')] = { draft: Boolean(draft) }
  }
  return args
}

type Save = {
  draft: boolean
  autosave: boolean
  /** Whether the site showed the document before this save */
  wasPublished: boolean
  /** The document as the site showed it before this save, when it did */
  live: Doc | null
  passwordChanged: boolean
}

// From each save's data, which Payload hands to both beforeChange and afterChange, to what was
// noted about it. Kept out of the data itself, which Payload would try to save.
const saves = new WeakMap<object, Save>()

/**
 * Runs last before a save: notes what kind of save it is, and, when a draft is published or
 * unpublished, what the site showed until now (the latest version may be a newer draft).
 */
export const noteSave: CollectionBeforeChangeHook = async ({
  collection,
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (skipped(req)) return data
  try {
    const key = pendingKey(collection.slug, operation === 'create' ? 'new' : originalDoc?.id)
    const pending = (req.context[key] ??
      req.context[pendingKey(collection.slug, 'many')] ??
      {}) as Pending
    delete req.context[key]
    const save: Save = {
      // As Payload decides it: the draft flag saves a draft unless the save publishes. The admin
      // publishes several items at once, and publishes changes made to several, with both.
      draft: Boolean(pending.draft) && data?._status !== 'published',
      autosave: Boolean(pending.autosave),
      wasPublished: false,
      live: null,
      // Payload takes the new password out of the data once it's hashed
      passwordChanged: Boolean(collection.auth && operation === 'update' && data?.password),
    }
    const restoring = req.context[pendingKey(collection.slug, 'restore')] as Restoring | undefined
    if (restoring && !restoring.draft && data?._status === 'draft' && originalDoc?.id != null) {
      // Restoring a draft version, not as a draft, makes the document itself that draft. If the
      // site showed it, that takes it off the site.
      const main = (await req.payload.findByID({
        collection: collection.slug,
        id: originalDoc.id,
        draft: false,
        depth: 0,
        select: { _status: true },
        overrideAccess: true,
        disableErrors: true,
        req,
      })) as unknown as Doc | null
      restoring.wasPublished = main?._status === 'published'
    }
    if (operation === 'update' && hasDrafts(collection) && !restoring && !save.draft) {
      if (originalDoc?._status === 'published') {
        // The latest version is what the site shows
        save.wasPublished = true
        save.live = originalDoc
      } else if (originalDoc?.id != null && !save.autosave) {
        // A newer draft: the site shows the document itself
        const live = (await req.payload.findByID({
          collection: collection.slug,
          id: originalDoc.id,
          draft: false,
          depth: 0,
          overrideAccess: true,
          disableErrors: true,
          req,
        })) as unknown as Doc | null
        save.wasPublished = live?._status === 'published'
        save.live = save.wasPublished ? live : null
      }
    }
    saves.set(data, save)
  } catch (err) {
    warn(req, err, `note a save in ${collection.slug}`)
  }
  return data
}

async function formTitle(req: PayloadRequest, form: unknown): Promise<string | null> {
  if (form && typeof form === 'object') return String((form as { title?: unknown }).title ?? '')
  if (typeof form !== 'number' && typeof form !== 'string') return null
  const found = await req.payload.findByID({
    collection: 'forms',
    id: form,
    depth: 0,
    select: { title: true },
    overrideAccess: true,
    disableErrors: true,
    req,
  })
  return found?.title ?? null
}

/**
 * What a visitor adding one of these is recorded as. Their fields are the visitor's details and
 * words, which the log never keeps: it says only that one was sent.
 */
const FROM_VISITORS: Record<string, Action> = {
  'form-submissions': 'submitted',
  messages: 'messageSent',
}

/**
 * What an item was called at the time: its title field, or for a form submission, its form's.
 * None for a message.
 */
async function titleOf(
  req: PayloadRequest,
  collection: SanitizedCollectionConfig,
  doc: Doc,
): Promise<string | null> {
  // A submission's own fields are the visitor's answers, which the log never keeps
  if (collection.slug === 'form-submissions') return formTitle(req, doc.form)
  // A message's title is its sender's name
  if (collection.slug === 'messages') return null
  const field = collection.admin?.useAsTitle
  const value = field && field !== 'id' ? doc[field] : undefined
  if ((typeof value === 'string' && value.trim()) || typeof value === 'number') return String(value)
  for (const fallback of ['email', 'title', 'name', 'filename']) {
    if (typeof doc[fallback] === 'string' && doc[fallback]) return doc[fallback] as string
  }
  return null
}

/** What a create or update did, or null for one that changed nothing worth recording */
function describeSave({
  collection,
  doc,
  operation,
  previousDoc,
  save,
  restoring,
}: {
  collection: SanitizedCollectionConfig
  doc: Doc
  operation: 'create' | 'update'
  previousDoc: Doc | undefined
  save: Save
  restoring: Restoring | undefined
}): { action: Action; changedFields?: string[] } | null {
  const drafts = hasDrafts(collection)
  if (operation === 'create') {
    if (FROM_VISITORS[collection.slug]) return { action: FROM_VISITORS[collection.slug] }
    if (!drafts) return { action: 'created' }
    return { action: doc._status === 'published' ? 'createdPublished' : 'createdDraft' }
  }

  const fields = changedFields(collection.flattenedFields, previousDoc, doc)
  // A new file for an upload, which only fields the admin hides show
  if (collection.upload && fileChanged(previousDoc, doc)) fields.push('file')
  if (save.passwordChanged) fields.push('password')

  if (restoring) {
    const action: Action =
      doc._status !== 'draft'
        ? 'restored'
        : !restoring.draft && restoring.wasPublished
          ? 'restoredUnpublished'
          : 'restoredDraft'
    return { action, changedFields: fields }
  }
  if (!drafts) return fields.length ? { action: 'updated', changedFields: fields } : null
  // Autosaves come every few seconds while someone edits a page or post. The publish that
  // follows says what changed on the site.
  if (save.autosave) return null

  if (doc._status === 'published') {
    // Compared with what the site showed, not the last draft: that's what publishing changed.
    // A first publish puts all of it on the site, so it lists nothing.
    if (!save.wasPublished) return { action: 'published', changedFields: [] }
    const published = changedFields(collection.flattenedFields, save.live, doc)
    return published.length ? { action: 'published', changedFields: published } : null
  }
  // Saved as a draft without the draft flag: the document itself became a draft
  if (!save.draft && save.wasPublished) return { action: 'unpublished', changedFields: fields }
  return fields.length ? { action: 'savedDraft', changedFields: fields } : null
}

/** Records creates and updates, after the collection's own hooks (revalidation included) */
export const logChange =
  (item: ItemType, { updates = true }: { updates?: boolean } = {}): CollectionAfterChangeHook =>
  async ({ collection, data, doc, operation, previousDoc, req }) => {
    if (skipped(req)) return doc
    try {
      if (operation === 'update' && !updates) return doc
      const restoreKey = pendingKey(collection.slug, 'restore')
      const restoring = req.context[restoreKey] as Restoring | undefined
      delete req.context[restoreKey]
      // Not noted (a hook replaced the data): count it as a draft, which never claims a change
      // reached the site
      const save = saves.get(data) ?? {
        draft: true,
        autosave: false,
        wasPublished: false,
        live: null,
        passwordChanged: false,
      }
      const what = describeSave({ collection, doc, operation, previousDoc, save, restoring })
      if (!what) return doc
      await recordActivity(req, {
        ...actorOf(req, { visitor: Boolean(FROM_VISITORS[collection.slug]) }),
        ...what,
        audience: item.audience,
        itemType: item.slug,
        kind: item.kind,
        docId: doc.id,
        title: await titleOf(req, collection, doc),
      })
    } catch (err) {
      warn(req, err, `record a change in ${collection.slug}`)
    }
    return doc
  }

/**
 * Notes someone deleting their own account, before it goes. The entries the request adds after
 * that, this delete's among them, name the person without linking to the account, which would
 * fail on PostgreSQL and undo the delete (see recordActivity). Before the delete, not after:
 * deleting several accounts at once runs their hooks side by side, so another account's entry can
 * be written once this account has gone but before this delete's afterDelete hooks run.
 */
export const noteOwnAccountDeleted: CollectionBeforeDeleteHook = ({ id, req }) => {
  if (req.user && String(req.user.id) === String(id)) req.context[OWN_ACCOUNT_DELETED] = true
}

export const logDelete =
  (item: ItemType): CollectionAfterDeleteHook =>
  async ({ collection, doc, id, req }) => {
    if (skipped(req)) return doc
    try {
      await recordActivity(req, {
        ...actorOf(req),
        action: 'deleted',
        audience: item.audience,
        itemType: item.slug,
        kind: item.kind,
        docId: id,
        title: await titleOf(req, collection, doc),
      })
    } catch (err) {
      warn(req, err, `record a delete in ${collection.slug}`)
    }
    return doc
  }

// A global's save, noted before it and read after it, as a collection's is (see noteSave)
const globalKey = (slug: string) => `activity:global:${slug}`

type GlobalSave = Omit<Save, 'passwordChanged'> & {
  /** Restoring an earlier version, which Payload writes over the global's own row */
  restoring?: boolean
}

/**
 * Notes what kind of save a global's is and, for one with drafts that isn't an autosave, what the
 * site showed until now: a global's own row holds what was last published (or unpublished),
 * and saving a draft leaves it alone, so before the save it's what the site shows.
 */
export const noteGlobalSave: GlobalBeforeOperationHook = async ({
  args,
  global,
  operation,
  req,
}) => {
  if (skipped(req)) return args
  if (operation === 'restoreVersion') {
    // Payload puts the version, published or a draft, in the global's own row: a draft takes the
    // page off the site
    let wasPublished = false
    try {
      const live = (await req.payload.db.findGlobal({ slug: global.slug, req })) as Doc | null
      wasPublished = live?._status === 'published'
    } catch (err) {
      warn(req, err, `note a restore of ${global.slug}`)
    }
    req.context[globalKey(global.slug)] = {
      draft: Boolean((args as { draft?: boolean } | undefined)?.draft),
      autosave: false,
      wasPublished,
      live: null,
      restoring: true,
    } satisfies GlobalSave
    return args
  }
  if (operation !== 'update') return args
  const { autosave, data, draft } = (args ?? {}) as {
    autosave?: boolean
    data?: { _status?: string }
    draft?: boolean
  }
  const save: GlobalSave = {
    draft: Boolean(draft) && data?._status !== 'published',
    autosave: Boolean(autosave),
    wasPublished: false,
    live: null,
  }
  if (hasDrafts(global) && !save.autosave) {
    try {
      const live = (await req.payload.db.findGlobal({
        slug: global.slug,
        req,
      })) as unknown as Doc | null
      save.wasPublished = live?._status === 'published'
      save.live = save.wasPublished ? live : null
    } catch (err) {
      warn(req, err, `note a save of ${global.slug}`)
    }
  }
  req.context[globalKey(global.slug)] = save
  return args
}

/** What a global's save did, or null for one that changed nothing worth recording */
function describeGlobalSave(
  global: SanitizedGlobalConfig,
  doc: Doc,
  previousDoc: Doc | undefined,
  save: GlobalSave | undefined,
): { action: Action; changedFields: string[] } | null {
  const fields = changedFields(global.flattenedFields, previousDoc, doc)
  if (save?.restoring) {
    const action: Action =
      doc._status === 'published'
        ? 'restored'
        : save.wasPublished
          ? 'restoredUnpublished'
          : 'restoredDraft'
    return { action, changedFields: fields }
  }
  if (!hasDrafts(global)) return fields.length ? { action: 'updated', changedFields: fields } : null
  // Autosaves come every few seconds while someone edits it with the live preview. The publish
  // that follows says what changed on the site.
  if (save?.autosave) return null
  if (doc._status === 'published') {
    // Compared with what the site showed, not the last draft: that's what publishing changed. A
    // first publish puts all of it on the site, so it lists nothing.
    if (!save) return fields.length ? { action: 'published', changedFields: fields } : null
    if (!save.wasPublished) return { action: 'published', changedFields: [] }
    const published = changedFields(global.flattenedFields, save.live, doc)
    return published.length ? { action: 'published', changedFields: published } : null
  }
  // Saved as a draft without the draft flag: the site no longer shows it
  if (save && !save.draft && save.wasPublished) {
    return { action: 'unpublished', changedFields: fields }
  }
  return fields.length ? { action: 'savedDraft', changedFields: fields } : null
}

export const logGlobalChange =
  (item: ItemType): GlobalAfterChangeHook =>
  async ({ doc, global, previousDoc, req }) => {
    if (skipped(req)) return doc
    try {
      const key = globalKey(global.slug)
      const save = req.context[key] as GlobalSave | undefined
      delete req.context[key]
      // A restore hands its hooks the version Payload saved, with the global's fields in it
      const saved =
        save?.restoring && doc?.version && typeof doc.version === 'object'
          ? (doc.version as Doc)
          : doc
      const what = describeGlobalSave(global, saved, previousDoc, save)
      if (!what) return doc
      await recordActivity(req, {
        ...actorOf(req),
        ...what,
        audience: item.audience,
        itemType: item.slug,
        title: typeof global.label === 'string' ? global.label : global.slug,
      })
    } catch (err) {
      warn(req, err, `record a change to ${global.slug}`)
    }
    return doc
  }

/**
 * Records a change written straight to the database, around Payload's usual saving, which runs
 * none of the hooks above: an editor saying whose voice a recording is, for example. Never throws.
 */
export async function logDirectChange(
  req: PayloadRequest,
  {
    action,
    audience,
    changedFields: fields,
    collection: slug,
    doc,
  }: {
    action: Action
    audience: Audience
    changedFields: string[]
    collection: CollectionSlug
    /** The item as it was read before the change */
    doc: { id: ID }
  },
): Promise<void> {
  if (skipped(req)) return
  try {
    const collection = req.payload.collections[slug].config
    const { singular } = collection.labels
    await recordActivity(req, {
      ...actorOf(req),
      action,
      audience,
      itemType: slug,
      kind: typeof singular === 'string' ? singular : slug,
      docId: doc.id,
      title: await titleOf(req, collection, doc as unknown as Doc),
      changedFields: fields,
    })
  } catch (err) {
    warn(req, err, `record a change in ${slug}`)
  }
}

// ---------------------------------------------------------------------------------------------
// Signing in, which only admins see. Payload has a hook for each but failing to sign in: that
// throws, so it's caught by the collection's afterError hook, which the REST API runs. The admin
// signs in through it; scripts sign in through the Local API, which isn't recorded.
// ---------------------------------------------------------------------------------------------

const LOGIN = 'activity:login'
const RESETTING = 'activity:resettingPassword'
// Clearly an email address: its domain ends in letters only, as "P@ss.w0rd" and "John@3.16" don't
const ADDRESS = /^[^\s@]+@(?:[a-z\d](?:[a-z\d-]*[a-z\d])?\.)+[a-z]{2,}$/i

/** An address with all but the first letter before the @ hidden: "j***@gmail.com" */
const masked = (address: string) => `${address.charAt(0)}***${address.slice(address.indexOf('@'))}`

type Account = { id: ID; name: string; locked: boolean }
type SignInAttempt = { email: string; account: Account | null }

// Entries about an account: only admins read them
const accounts = (
  item: ItemType,
  account: Account | null,
): Pick<Entry, 'audience' | 'itemType' | 'kind' | 'docId' | 'title'> => ({
  audience: 'admins',
  itemType: account ? item.slug : null,
  kind: account ? item.kind : null,
  docId: account?.id ?? null,
  title: account?.name ?? null,
})

async function findAccount(
  req: PayloadRequest,
  slug: string,
  typed: unknown,
): Promise<Account | null> {
  const email = typeof typed === 'string' ? typed.toLowerCase().trim() : ''
  if (!email) return null
  const account = await req.payload.db.findOne<{
    id: ID
    name?: string | null
    email?: string | null
    lockUntil?: string | null
  }>({
    collection: slug as CollectionSlug,
    where: { email: { equals: email } },
    select: { name: true, email: true, lockUntil: true },
    req,
  })
  // Exactly the account's email, whatever the database counts as equal
  if (!account || account.email?.toLowerCase() !== email) return null
  const locked = Boolean(account.lockUntil && new Date(account.lockUntil).getTime() > Date.now())
  return { id: account.id, name: nameOf(account), locked }
}

/**
 * Before signing in, notes the account the email belongs to and whether it was already locked:
 * afterwards, Payload's error doesn't say whether this attempt was the one that locked it.
 */
export const noteSignIn: CollectionBeforeOperationHook = async ({
  args,
  collection,
  operation,
  req,
}) => {
  if (operation === 'resetPassword') req.context[RESETTING] = true
  if (operation !== 'login' || skipped(req)) return args
  const typed = (args as { data?: { email?: unknown } }).data?.email
  try {
    req.context[LOGIN] = {
      email: typeof typed === 'string' ? typed.trim() : '',
      account: await findAccount(req, collection.slug, typed),
    } satisfies SignInAttempt
  } catch (err) {
    warn(req, err, 'look up an account signing in')
  }
  return args
}

export const logSignIn =
  (item: ItemType): CollectionAfterLoginHook =>
  async ({ req, user }) => {
    // Resetting a password signs the person in too; that's recorded as the reset
    if (skipped(req) || req.context[RESETTING]) return user
    await recordActivity(req, {
      ...accounts(item, { id: user.id, name: nameOf(user), locked: false }),
      action: 'signedIn',
      who: personOf(user),
      user: user.id,
    })
    return user
  }

const isError = (error: unknown, type: typeof AuthenticationError | typeof LockedAuth) =>
  error instanceof type || (error as Error | undefined)?.name === type.name

/**
 * A wrong password, an unknown email, or a locked account. Of what was typed, only the email is
 * kept: in full when it's an account's. Someone may type their password in the email box, so
 * anything else is kept only when it's clearly an address, and then mostly hidden.
 */
export const logFailedSignIn =
  (item: ItemType): CollectionAfterErrorHook =>
  async ({ collection, error, req }) => {
    const attempt = req.context[LOGIN] as SignInAttempt | undefined
    const locked = isError(error, LockedAuth)
    if (!attempt || skipped(req) || (!locked && !isError(error, AuthenticationError))) return
    delete req.context[LOGIN]
    const { account, email } = attempt
    // Whether this attempt locked the account. The wrong password that reaches the limit is
    // turned away as only a wrong password: the lock stops the next attempt. So look again.
    let lockedNow = false
    if (account && !account.locked) {
      try {
        lockedNow = locked || Boolean((await findAccount(req, collection.slug, email))?.locked)
      } catch (err) {
        warn(req, err, 'check whether an account was locked')
      }
    }
    const minutes = Math.round((collection.auth?.lockTime ?? 0) / 60_000)
    const kept = account ? email : ADDRESS.test(email) ? masked(email) : null
    await recordActivity(req, {
      ...accounts(item, account),
      action: lockedNow ? 'lockedOut' : 'signInFailed',
      who: 'someone',
      email: kept,
      detail: lockedNow
        ? `Nobody can sign in to it for ${minutes} minutes`
        : account
          ? locked
            ? 'The account is locked'
            : 'Wrong password'
          : kept
            ? 'No account has that email'
            : 'What was typed isn’t an email address, so it isn’t kept',
    })
  }

/** A reset email sent. Anyone can ask for one, but only the account's owner gets the link. */
export const logResetRequest =
  (item: ItemType): CollectionAfterForgotPasswordHook =>
  async ({ args, collection }) => {
    const req = (args as { req?: PayloadRequest } | undefined)?.req
    if (!req || skipped(req)) return
    try {
      const account = await findAccount(req, collection.slug, args?.data?.email)
      if (!account) return
      await recordActivity(req, {
        ...accounts(item, account),
        action: 'resetRequested',
        who: req.user ? personOf(req.user) : 'someone',
        user: req.user?.id ?? null,
      })
    } catch (err) {
      warn(req, err, 'record a password reset request')
    }
  }

/** A password reset with the emailed link, and an admin unlocking an account */
export const logAccountOperation =
  (item: ItemType): CollectionAfterOperationHook =>
  async ({ args, collection, operation, req, result }) => {
    if (skipped(req)) return result
    try {
      if (operation === 'resetPassword') {
        delete req.context[RESETTING]
        const user = (result as { user?: { id: ID; name?: string; email?: string } } | undefined)
          ?.user
        if (user) {
          await recordActivity(req, {
            ...accounts(item, { id: user.id, name: nameOf(user), locked: false }),
            action: 'passwordReset',
            who: personOf(user),
            user: user.id,
          })
        }
      } else if (operation === 'unlock' && result) {
        const typed = (args as { data?: { email?: unknown } }).data?.email
        const account = await findAccount(req, collection.slug, typed)
        if (account) {
          await recordActivity(req, {
            ...accounts(item, account),
            ...actorOf(req),
            action: 'unlocked',
          })
        }
      }
    } catch (err) {
      warn(req, err, `record ${operation}`)
    }
    return result
  }
