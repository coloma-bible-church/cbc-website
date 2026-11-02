/**
 * Copies the site's documents from MongoDB (Cosmos DB) into an empty PostgreSQL database, through
 * Payload on PostgreSQL, for the move between them. scripts/copy-mongo-to-postgres.ts runs it;
 * see there for how, and src/database/remap.ts for how documents and their references change.
 *
 * The copy happens in one transaction: if anything fails, or the counts at the end don't match,
 * PostgreSQL is left as it was. Payload's own write functions do the writing (straight to the
 * database, so no hooks run: nothing is checked for duplicates, logged or revalidated again), with
 * each document's new id given. Search results aren't copied but made again from the posts, once
 * the copy is in.
 */
import { createRequire } from 'module'
import { pathToFileURL } from 'url'
import {
  buildVersionCollectionFields,
  buildVersionGlobalFields,
  createLocalReq,
  type CollectionSlug,
  type FlattenedField,
  type Migration,
  type Payload,
  type PayloadRequest,
  type SanitizedCollectionConfig,
} from 'payload'
import type { PostgresAdapter } from '@payloadcms/db-postgres'
import { sql } from '@payloadcms/db-postgres/drizzle'

import { ACTIVITY_SLUG } from '../activity/record'
import { migrations } from '../migrations'
import { SEARCH_COLLECTIONS } from '../plugins'
import { redact } from '../sermons/importMapping'
import {
  idKey,
  isPendingJob,
  isSimplePreference,
  mongoCollectionName,
  mongoVersionsName,
  orphanedBy,
  podcastGuidOf,
  publicIdOf,
  remapActivityDocId,
  remapDocument,
  remapJobInput,
  writeOrder,
  type IdMaps,
  type RemapNotes,
} from './remap'

type Doc = Record<string, unknown>

/** Where the documents come from: MongoDB (./mongoSource.ts), or the tests' own */
export interface Source {
  /** The names of its collections */
  collections(): Promise<string[]>
  /** Every document's _id in a collection, in order */
  ids(collection: string): Promise<unknown[]>
  /** The documents with these ids, in any order; any that are gone are missing */
  read(collection: string, ids: unknown[]): Promise<Doc[]>
  /** How many documents a collection has now */
  count(collection: string): Promise<number>
}

/** How the copy ended, as the script's exit code */
export const EXIT = {
  /** Copied, and every count matches */
  copied: 0,
  /** Something failed; PostgreSQL is as it was */
  failed: 1,
  /** Run the wrong way: a setting or option is missing or wrong */
  usage: 2,
  /** PostgreSQL already has documents, and --replace wasn't given; nothing changed */
  notEmpty: 3,
  /** The counts don't match (MongoDB changed during the copy?); PostgreSQL is as it was */
  countsDiffer: 4,
  /** Copied, but the search results couldn't be made again: reindex from the admin */
  searchNotRebuilt: 5,
} as const

export class CopyStop extends Error {
  constructor(
    message: string,
    readonly code: number,
  ) {
    super(message)
  }
}

/** Payload's own collections that aren't copied, and why */
const NOT_COPIED: Record<string, string> = {
  'payload-locked-documents': 'who had which document open',
  'payload-kv': "Payload's scratch space",
  'payload-migrations': 'PostgreSQL has its own, from src/migrations',
  search: 'made again from the posts once the copy is in',
}

// Written after everything else: they name documents in ways PostgreSQL doesn't check (an
// activity entry's item id is text, a job's input is JSON), so they wait until every other
// document is in, or known to be gone
const LAST = ['payload-jobs', ACTIVITY_SLUG]

// Added to by the site itself, even with nobody editing: visitors' form submissions and their
// activity entries, sign-in attempts, admin preferences and voiceprints from opening the admin. One
// added while the copy runs is left behind, and listed, rather than stopping the copy. For the real
// move the site pauses all changes (src/proxy.ts), so then there are none of the first three.
const ADDED_BY_THE_SITE = [ACTIVITY_SLUG, 'form-submissions', 'payload-preferences', 'voiceprints']

export type CopyOptions = {
  payload: Payload
  source: Source
  /** Empty PostgreSQL first, if it has documents */
  replace?: boolean
  /** Do everything, then undo it: checks the copy would work */
  dryRun?: boolean
  /** Documents read from MongoDB at a time */
  batchSize?: number
  log?: (line: string) => void
}

type Plan = {
  slug: string
  /** Its MongoDB collection */
  from: string
  config: SanitizedCollectionConfig
  /** Old ids to copy, in order */
  ids: unknown[]
  /** Documents read already, for collections only partly copied */
  read?: Map<string, Doc>
  /** In MongoDB when the copy began */
  inSource: number
  /** Not to be copied by design (finished jobs, preferences naming documents), and why */
  notWanted: number
  notWantedWhy?: string
  written: number
  /** Left out because a document they can't do without is gone, by why */
  orphans: Map<string, number>
  /** Gone from MongoDB between reading the ids and the documents */
  vanished: number
  /** References to deleted documents taken out, by field */
  dangling: Map<string, number>
  richTextRemoved: number
  unknownBlocks: string[]
  nulsRemoved: number
}

type Count = { label: string; inSource: number; written: number; leftOut?: string }

type DrizzleHelpers = {
  upsertRow: (args: Record<string, unknown>) => Promise<unknown>
  toSnakeCase: (text: string) => string
}

/**
 * upsertRow writes a version or global with the id and timestamps it's given, which Payload's
 * createVersion and createGlobal don't allow. It comes from Payload's PostgreSQL adapter's own
 * copy of @payloadcms/drizzle, so it's always the one the adapter uses.
 */
async function drizzleHelpers(): Promise<DrizzleHelpers> {
  const adapter = createRequire(import.meta.url).resolve('@payloadcms/db-postgres')
  const load = async <T>(name: string) =>
    (await import(pathToFileURL(createRequire(adapter).resolve(name)).href)) as T
  const drizzle = await load<{ upsertRow: DrizzleHelpers['upsertRow'] }>('@payloadcms/drizzle')
  const drizzleEntry = createRequire(adapter).resolve('@payloadcms/drizzle')
  const snake = (await import(
    pathToFileURL(createRequire(drizzleEntry).resolve('to-snake-case')).href
  )) as { default: (text: string) => string }
  return { upsertRow: drizzle.upsertRow, toSnakeCase: snake.default }
}

/**
 * A database error as it's safe to print: PostgreSQL's own message names the table, column or
 * constraint, but not the values (its detail, which can show an email address, is left out).
 * Drizzle's wrapper quotes the whole query with its values, so it's never printed.
 */
export function describeError(err: unknown): string {
  let e: unknown = err
  for (let depth = 0; e && typeof e === 'object' && depth < 6; depth++) {
    const { code, message, cause } = e as { code?: unknown; message?: unknown; cause?: unknown }
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code) && typeof message === 'string') {
      return `${message} (PostgreSQL error ${code})`
    }
    e = cause
  }
  const message =
    typeof (err as { message?: unknown })?.message === 'string'
      ? (err as { message: string }).message
      : String(err)
  if (/failed query/i.test(message)) return 'a database query failed'
  return redact(message)
}

const quote = (name: string) => `"${name.replace(/"/g, '""')}"`
const literal = (text: string) => `'${text.replace(/'/g, "''")}'`

function chunks<T>(items: T[], size: number): T[][] {
  const out: T[][] = []
  for (let i = 0; i < items.length; i += size) out.push(items.slice(i, i + size))
  return out
}

const addTo = (counts: Map<string, number>, key: string, by = 1) =>
  counts.set(key, (counts.get(key) ?? 0) + by)

// MongoDB takes `latest` off a version once a newer one is saved; PostgreSQL sets it to false
const isLatest = (version: Doc) => version.latest === true

export async function copyMongoToPostgres({
  payload,
  source,
  replace = false,
  dryRun = false,
  batchSize = 100,
  log = console.log,
}: CopyOptions): Promise<number> {
  const db = payload.db as unknown as PostgresAdapter
  if (db.name !== 'postgres') {
    throw new CopyStop('DATABASE_URL must be a postgres:// URL', EXIT.usage)
  }
  const { config } = payload
  const helpers = await drizzleHelpers()
  const schema = db.schemaName || 'public'
  const table = (slug: string) => db.tableNameMap.get(helpers.toSnakeCase(slug))!
  const versionsTable = (slug: string) =>
    db.tableNameMap.get(`_${helpers.toSnakeCase(slug)}${db.versionsSuffix ?? '_v'}`)!
  const qualified = (name: string) => `${quote(schema)}.${quote(name)}`

  // --- The tables, from the migrations, as production makes them. Not pushed: Payload's dev push
  // leaves the database unable to take migrations without asking, which a workflow can't answer.
  const migrationsTable = table('payload-migrations')
  const pushed = await db.drizzle.execute(
    sql.raw(
      `SELECT 1 FROM information_schema.tables WHERE table_schema = ${literal(schema)} ` +
        `AND table_name = ${literal(migrationsTable)}`,
    ),
  )
  if (pushed.rows.length) {
    const dev = await db.drizzle.execute(
      sql.raw(`SELECT 1 FROM ${qualified(migrationsTable)} WHERE batch = -1 LIMIT 1`),
    )
    if (dev.rows.length) {
      throw new CopyStop(
        "PostgreSQL's tables were made by Payload's development push, not src/migrations. Copy " +
          'into a new, empty database.',
        EXIT.usage,
      )
    }
  }
  log('Making the tables PostgreSQL is missing (src/migrations)...')
  // The ones the site runs as it starts (prodMigrations in src/payload.config.ts)
  await db.migrate({ migrations: migrations as unknown as Migration[] })

  const txID = await db.beginTransaction()
  if (typeof txID !== 'string' && typeof txID !== 'number') {
    throw new Error("Couldn't start a transaction")
  }
  const req: PayloadRequest = await createLocalReq({}, payload)
  req.transactionID = txID
  const tx = db.sessions[txID].db as unknown as {
    execute: (query: ReturnType<typeof sql.raw>) => Promise<{ rows: Doc[] }>
  }
  const query = async (text: string) => (await tx.execute(sql.raw(text))).rows

  try {
    // The transaction waits while MongoDB is read, which can take minutes when Cosmos DB is busy;
    // a server set to end idle transactions must not end this one (for this transaction only)
    await query('SET LOCAL idle_in_transaction_session_timeout = 0')

    // --- Only into an empty database, unless told to replace what's there
    const tablesToCheck = [
      ...config.collections
        .filter((c) => c.slug !== 'payload-migrations')
        .map((c) => ({ label: c.slug, name: table(c.slug) })),
      ...config.collections
        .filter((c) => c.versions)
        .map((c) => ({ label: `${c.slug} (versions)`, name: versionsTable(c.slug) })),
      ...config.globals.map((g) => ({ label: g.slug, name: table(g.slug) })),
    ]
    const nonEmpty: string[] = []
    for (const { label, name } of tablesToCheck) {
      const [{ n }] = await query(`SELECT count(*)::int AS n FROM ${qualified(name)}`)
      if (Number(n) > 0) nonEmpty.push(`${label} (${n})`)
    }
    if (nonEmpty.length && !replace) {
      throw new CopyStop(
        `PostgreSQL already has documents: ${nonEmpty.join(', ')}. Nothing was copied. To ` +
          'replace them with a fresh copy from MongoDB, run again with --replace.',
        EXIT.notEmpty,
      )
    }
    if (nonEmpty.length) {
      log(`Emptying PostgreSQL first (--replace): ${nonEmpty.join(', ')}`)
      const all = Object.keys(db.tables).filter((name) => name !== migrationsTable)
      await query(`TRUNCATE ${all.map(qualified).join(', ')} RESTART IDENTITY CASCADE`)
    }

    // --- What to copy, and every document's new id: 1, 2, 3... in each collection, in the order
    // MongoDB made them (an ObjectId starts with the time it was made)
    const inMongo = new Set(await source.collections())
    const known = new Set<string>()
    const notCopied: Count[] = []
    const plans: Plan[] = []
    const maps: IdMaps = new Map()

    for (const collection of config.collections) {
      const from = mongoCollectionName(collection.slug)
      known.add(from)
      if (collection.versions) known.add(mongoVersionsName(collection.slug))
      const has = inMongo.has(from)
      if (NOT_COPIED[collection.slug]) {
        const n = has ? await source.count(from) : 0
        if (n) {
          const why = NOT_COPIED[collection.slug]
          notCopied.push({ label: collection.slug, inSource: n, written: 0, leftOut: why })
        }
        continue
      }
      const plan: Plan = {
        slug: collection.slug,
        from,
        config: collection,
        ids: [],
        inSource: 0,
        notWanted: 0,
        written: 0,
        orphans: new Map(),
        vanished: 0,
        dangling: new Map(),
        richTextRemoved: 0,
        unknownBlocks: [],
        nulsRemoved: 0,
      }
      if (has) {
        const ids = await source.ids(from)
        plan.inSource = ids.length
        const wanted =
          collection.slug === 'payload-jobs'
            ? { keep: isPendingJob, why: 'finished jobs, which are history' }
            : collection.slug === 'payload-preferences'
              ? { keep: isSimplePreference, why: 'admin preferences that name a document' }
              : undefined
        if (wanted) {
          // Read whole, as which to copy depends on what they say
          plan.read = new Map()
          for (const chunk of chunks(ids, batchSize)) {
            for (const doc of await source.read(from, chunk)) {
              if (wanted.keep(doc)) plan.read.set(idKey(doc._id)!, doc)
            }
          }
          plan.ids = ids.filter((id) => plan.read!.has(idKey(id)!))
          plan.notWanted = ids.length - plan.ids.length
          plan.notWantedWhy = wanted.why
        } else {
          plan.ids = ids
        }
      }
      maps.set(collection.slug, new Map(plan.ids.map((id, i) => [idKey(id)!, i + 1])))
      plans.push(plan)
    }
    known.add('globals')
    for (const global of config.globals) {
      if (global.versions) known.add(mongoVersionsName(global.slug))
    }
    const unknown = [...inMongo].filter((name) => !known.has(name) && !name.startsWith('system.'))

    // --- The documents, collection by collection, so what each points at is mostly in already
    const bySlug = new Map(plans.map((plan) => [plan.slug, plan]))
    const order = writeOrder(
      plans.map((plan) => plan.config),
      config,
    ).sort((a, b) => Number(LAST.includes(a)) - Number(LAST.includes(b)))
    const done = new Set<string>()
    let current = ''
    let currentId = 0
    const written = (slug: string, id: number) =>
      done.has(slug) || (slug === current && id <= currentId)
    const guids = new Map<string, string>()
    const rowIds = new Set<string>()
    const deferred: { plan: Plan; doc: Doc; id: number }[] = []
    const danglingByDoc = new Map<string, string[]>()

    const prepare = (plan: Plan, doc: Doc, writtenYet?: typeof written) => {
      const fields = plan.config.flattenedFields
      // The first time (writtenYet) settles its rows' ids; written again later, it keeps them
      const { data, notes } = remapDocument(fields, doc, {
        config,
        maps,
        written: writtenYet,
        req,
        rowIds: writtenYet && rowIds,
      })
      const missing = orphanedBy(fields, doc, notes, Boolean(plan.config.versions?.drafts))
      let orphan = missing ? `its ${missing} was deleted` : undefined
      if (plan.slug === 'sermons') {
        // What podcast apps know the episode by, as the feed gave it on MongoDB
        const guid = podcastGuidOf(doc)
        data.podcastGuid = guid
        guids.set(idKey(doc._id)!, guid)
      } else if (plan.slug === 'sermon-audio') {
        // What its address on the site and in the feed is made from, kept from MongoDB
        data.publicId = publicIdOf(doc)
      } else if (plan.slug === 'posts') {
        // Filled in from the authors each time a post is read; any kept would name old ids
        delete data.populatedAuthors
      } else if (plan.slug === ACTIVITY_SLUG) {
        const docId = remapActivityDocId(doc, maps)
        if (docId !== undefined) data.docId = docId
      } else if (plan.slug === 'payload-jobs') {
        const input = remapJobInput(doc.input, maps)
        if (input === undefined) orphan = 'the document it was to publish was deleted'
        else data.input = input
        // A job MongoDB's site was running when the copy began is run again here: publishing
        // twice does no harm
        data.processing = false
      }
      return { data, notes, orphan }
    }

    /**
     * Writes a document. A failure stops the copy, except in a dry run, which goes on to list every
     * document that can't be copied: each is written inside a savepoint, so one that fails is
     * undone on its own, and the transaction carries on.
     */
    const problems: string[] = []
    const attempt = async (what: string, write: () => Promise<unknown>): Promise<boolean> => {
      if (!dryRun) {
        try {
          await write()
        } catch (err) {
          throw new Error(`Couldn't copy ${what}: ${describeError(err)}`)
        }
        return true
      }
      await query('SAVEPOINT copy_document')
      try {
        await write()
        await query('RELEASE SAVEPOINT copy_document')
        return true
      } catch (err) {
        await query('ROLLBACK TO SAVEPOINT copy_document')
        problems.push(`${what}: ${describeError(err)}`)
        return false
      }
    }

    const noteDangling = (plan: Plan, key: string, notes: RemapNotes) => {
      danglingByDoc.set(`${plan.slug}:${key}`, notes.dangling)
      plan.richTextRemoved += notes.richTextRemoved
      plan.unknownBlocks.push(...notes.unknownBlocks)
      plan.nulsRemoved += notes.nulsRemoved
    }

    for (const slug of order) {
      const plan = bySlug.get(slug)!
      const ids = maps.get(slug)!
      current = slug
      currentId = 0
      if (plan.ids.length) log(`Copying ${slug} (${plan.ids.length})...`)
      for (const chunk of chunks(plan.ids, batchSize)) {
        const docs = plan.read
          ? chunk.map((id) => plan.read!.get(idKey(id)!)!)
          : await source.read(plan.from, chunk)
        const byKey = new Map(docs.map((doc) => [idKey(doc._id)!, doc]))
        for (const oldId of chunk) {
          const key = idKey(oldId)!
          const id = ids.get(key)!
          const doc = byKey.get(key)
          if (!doc) {
            plan.vanished++
            ids.delete(key)
            continue
          }
          const { data, notes, orphan } = prepare(plan, doc, written)
          if (orphan) {
            addTo(plan.orphans, orphan)
            // Anything pointing at it now finds it gone
            ids.delete(key)
            continue
          }
          currentId = id
          const copied = await attempt(`${slug} ${key}`, () =>
            payload.db.create({
              collection: slug as CollectionSlug,
              customID: id,
              data,
              req,
              returning: false,
            }),
          )
          if (!copied) {
            // A dry run carries on without it, as though it were gone
            ids.delete(key)
            continue
          }
          plan.written++
          noteDangling(plan, key, notes)
          if (notes.deferred) deferred.push({ plan, doc, id })
        }
      }
      done.add(slug)
    }

    // --- The references left out above, now that everything is in
    if (deferred.length)
      log(`Filling in ${deferred.length} references to documents copied later...`)
    for (const { plan, doc, id } of deferred) {
      const { data, notes } = prepare(plan, doc)
      await attempt(`${plan.slug} ${idKey(doc._id)}`, () =>
        payload.db.updateOne({
          collection: plan.slug as CollectionSlug,
          id,
          data,
          req,
          returning: false,
        }),
      )
      danglingByDoc.set(`${plan.slug}:${idKey(doc._id)}`, notes.dangling)
    }
    for (const [docKey, paths] of danglingByDoc) {
      const plan = bySlug.get(docKey.slice(0, docKey.indexOf(':')))!
      for (const path of paths) addTo(plan.dangling, path)
    }

    // --- Versions: each collection's, with their document's new id
    const versionCounts: Count[] = []
    for (const plan of plans.filter((p) => p.config.versions)) {
      const from = mongoVersionsName(plan.slug)
      const fields = buildVersionCollectionFields(config, plan.config, true) as FlattenedField[]
      const count: Count = { label: `${plan.slug} (versions)`, inSource: 0, written: 0 }
      versionCounts.push(count)
      if (!inMongo.has(from)) continue
      const ids = await source.ids(from)
      count.inSource = ids.length
      if (ids.length) log(`Copying the versions of ${plan.slug} (${ids.length})...`)
      let id = 0
      let vanished = 0
      for (const chunk of chunks(ids, batchSize)) {
        const byKey = new Map((await source.read(from, chunk)).map((doc) => [idKey(doc._id)!, doc]))
        for (const oldId of chunk) {
          const doc = byKey.get(idKey(oldId)!)
          if (!doc) {
            vanished++
            continue
          }
          id++
          const { data, notes } = remapDocument(fields, doc, { config, maps, req })
          data.latest = isLatest(doc)
          if (plan.slug === 'posts' && data.version && typeof data.version === 'object') {
            delete (data.version as Doc).populatedAuthors
          }
          if (plan.slug === 'sermons' && data.version && typeof data.version === 'object') {
            const parent = idKey(doc.parent) ?? ''
            ;(data.version as Doc).podcastGuid =
              guids.get(parent) ??
              podcastGuidOf({ ...((doc.version as Doc | undefined) ?? {}), _id: doc.parent })
          }
          const copied = await attempt(`a version of ${plan.slug} ${idKey(doc.parent)}`, () =>
            helpers.upsertRow({
              adapter: db,
              collectionSlug: plan.slug,
              customID: id,
              data,
              db: tx,
              fields,
              ignoreResult: 'idOnly',
              operation: 'create',
              req,
              tableName: versionsTable(plan.slug),
            }),
          )
          if (!copied) continue
          count.written++
          for (const path of notes.dangling) addTo(plan.dangling, `versions: ${path}`)
          plan.richTextRemoved += notes.richTextRemoved
          plan.unknownBlocks.push(...notes.unknownBlocks)
          plan.nulsRemoved += notes.nulsRemoved
        }
      }
      if (vanished) count.leftOut = `${vanished} gone from MongoDB during the copy`
    }

    // --- Globals (the header and footer), all kept in one MongoDB collection, and their versions
    const globalCounts: Count[] = []
    const globalDocs = inMongo.has('globals')
      ? await source.read('globals', await source.ids('globals'))
      : []
    for (const global of config.globals) {
      const doc = globalDocs.find((d) => d.globalType === global.slug)
      const count: Count = { label: global.slug, inSource: doc ? 1 : 0, written: 0 }
      globalCounts.push(count)
      if (doc) {
        const { data } = remapDocument(global.flattenedFields, doc, { config, maps, req, rowIds })
        const copied = await attempt(`the ${global.slug}`, () =>
          helpers.upsertRow({
            adapter: db,
            data,
            db: tx,
            fields: global.flattenedFields,
            globalSlug: global.slug,
            ignoreResult: true,
            operation: 'create',
            req,
            tableName: table(global.slug),
          }),
        )
        if (copied) count.written++
      }
      if (!global.versions) continue
      const from = mongoVersionsName(global.slug)
      const fields = buildVersionGlobalFields(config, global, true) as FlattenedField[]
      const versions: Count = { label: `${global.slug} (versions)`, inSource: 0, written: 0 }
      globalCounts.push(versions)
      if (!inMongo.has(from)) continue
      const ids = await source.ids(from)
      versions.inSource = ids.length
      let id = 0
      for (const chunk of chunks(ids, batchSize)) {
        const byKey = new Map((await source.read(from, chunk)).map((doc) => [idKey(doc._id)!, doc]))
        for (const oldId of chunk) {
          const version = byKey.get(idKey(oldId)!)
          if (!version) continue
          const { data } = remapDocument(fields, version, { config, maps, req })
          data.latest = isLatest(version)
          const customID = ++id
          const copied = await attempt(`a version of the ${global.slug}`, () =>
            helpers.upsertRow({
              adapter: db,
              customID,
              data,
              db: tx,
              fields,
              globalSlug: global.slug,
              ignoreResult: 'idOnly',
              operation: 'create',
              req,
              tableName: versionsTable(global.slug),
            }),
          )
          if (copied) versions.written++
        }
      }
    }
    const strayGlobals = globalDocs.filter(
      (d) => !config.globals.some((g) => g.slug === d.globalType),
    ).length

    // --- New documents carry on from the highest id in each table. Not in a dry run: setting a
    // sequence isn't undone with the rest, and it would take a live site's numbering back.
    const serials = dryRun
      ? []
      : await query(
          `SELECT table_name FROM information_schema.columns WHERE table_schema = ` +
            `${literal(schema)} AND column_name = 'id' AND ` +
            `column_default LIKE 'nextval(%'`,
        )
    for (const { table_name } of serials) {
      const name = qualified(String(table_name))
      await query(
        `SELECT setval(pg_get_serial_sequence(${literal(name)}, 'id'), ` +
          `COALESCE((SELECT max(id) FROM ${name}), 0) + 1, false)`,
      )
    }

    // --- The counts: MongoDB's, what was written, and what PostgreSQL now has
    let mismatch = false
    const addedDuringCopy: string[] = []
    const lines: string[] = []
    const row = (label: string, inSource: number, wrote: number, note = '') =>
      lines.push(
        [
          `  ${label.padEnd(28)}`,
          String(inSource).padStart(9),
          String(wrote).padStart(9),
          ...(note ? [` ${note}`] : []),
        ].join(' '),
      )
    lines.push(`  ${'collection'.padEnd(28)} ${'MongoDB'.padStart(9)} ${'copied'.padStart(9)}`)
    for (const plan of plans) {
      const { totalDocs } = await payload.db.count({
        collection: plan.slug as CollectionSlug,
        req,
      })
      const now = inMongo.has(plan.from) ? await source.count(plan.from) : 0
      const orphans = [...plan.orphans].map(([why, n]) => `${n} left out: ${why}`)
      const leftOut = [...plan.orphans.values()].reduce((a, b) => a + b, 0)
      const notes = [
        ...(plan.notWanted ? [`${plan.notWanted} not copied: ${plan.notWantedWhy}`] : []),
        ...orphans,
      ]
      const wanted = plan.inSource - plan.notWanted
      if (plan.vanished) notes.push(`${plan.vanished} gone from MongoDB during the copy`)
      const added = now > plan.inSource && ADDED_BY_THE_SITE.includes(plan.slug)
      if (added) {
        notes.push(`${now - plan.inSource} added during the copy, not copied`)
        addedDuringCopy.push(`${plan.slug} (${now - plan.inSource})`)
      } else if (now !== plan.inSource) {
        notes.push(`MongoDB has ${now} now: it changed during the copy`)
      }
      const ok =
        totalDocs === plan.written &&
        plan.written + leftOut === wanted &&
        !plan.vanished &&
        (now === plan.inSource || added)
      if (!ok) {
        mismatch = true
        if (totalDocs !== plan.written) notes.push(`PostgreSQL has ${totalDocs}`)
        notes.push('DIFFERS')
      }
      if (plan.inSource || !ok) row(plan.slug, plan.inSource, plan.written, notes.join('; '))
    }
    for (const count of [...versionCounts, ...globalCounts]) {
      const plan = bySlug.get(count.label.replace(/ \(versions\)$/, ''))
      let inPostgres = count.written
      if (plan && count.label.endsWith('(versions)')) {
        const collection = plan.slug as CollectionSlug
        inPostgres = (await payload.db.countVersions({ collection, req })).totalDocs
      }
      const ok = inPostgres === count.written && count.written === count.inSource
      if (!ok) mismatch = true
      const note = [count.leftOut, ok ? '' : 'DIFFERS'].filter(Boolean).join('; ')
      if (count.inSource || !ok) row(count.label, count.inSource, count.written, note)
    }
    log('')
    log(dryRun ? 'What the copy would write (a dry run: nothing is kept):' : 'Copied:')
    for (const line of lines) log(line)
    if (addedDuringCopy.length) {
      log('')
      log(`Added in MongoDB during the copy, so not copied: ${addedDuringCopy.join(', ')}`)
    }
    if (notCopied.length) {
      log('')
      log('Not copied, by design:')
      for (const c of notCopied) log(`  ${c.label}: ${c.inSource} (${c.leftOut})`)
    }
    const danglingLines = plans.flatMap((plan) =>
      [...plan.dangling].map(([path, n]) => `  ${plan.slug}: ${path} (${n})`),
    )
    if (danglingLines.length) {
      log('')
      log('References to documents that had been deleted, taken out:')
      for (const line of danglingLines) log(line)
    }
    for (const plan of plans) {
      if (plan.nulsRemoved) {
        log(
          `  ${plan.slug}: ${plan.nulsRemoved} NUL characters taken out of text (PostgreSQL can't store them)`,
        )
      }
      if (plan.richTextRemoved) {
        log(
          `  ${plan.slug}: ${plan.richTextRemoved} links or embeds in rich text to deleted ` +
            'documents (a link keeps its text)',
        )
      }
      if (plan.unknownBlocks.length) {
        mismatch = true
        log(
          `  ${plan.slug}: blocks of a kind the site no longer has: ` +
            plan.unknownBlocks.join(', '),
        )
      }
    }
    if (unknown.length || strayGlobals) {
      log('')
      log(
        "MongoDB collections the site doesn't use, not copied: " +
          [...unknown, ...(strayGlobals ? [`${strayGlobals} unknown globals`] : [])].join(', '),
      )
    }

    if (problems.length) {
      throw new CopyStop(
        [
          `${problems.length} documents can't be copied as they are, so nothing was kept. Fix ` +
            'them on the site (or delete them), then run the copy again:',
          ...problems.slice(0, 100).map((problem) => `  ${problem}`),
          ...(problems.length > 100 ? [`  ...and ${problems.length - 100} more`] : []),
        ].join('\n'),
        EXIT.failed,
      )
    }
    if (mismatch) {
      throw new CopyStop(
        'The copy differs from MongoDB (DIFFERS or blocks above), so nothing was kept: ' +
          'PostgreSQL is as it was. If MongoDB changed during the copy, run it again while ' +
          'nobody is editing the site.',
        EXIT.countsDiffer,
      )
    }
    if (dryRun) {
      await db.rollbackTransaction(txID)
      log('')
      log('Dry run: everything would copy. Nothing was kept.')
      return EXIT.copied
    }
    await db.commitTransaction(txID)
  } catch (err) {
    await db.rollbackTransaction(txID).catch(() => {})
    throw err
  }

  // --- Search results, made again from the posts by the search plugin's own reindex, as an admin
  // would from the admin
  log('')
  try {
    const { docs } = await payload.find({
      collection: 'users',
      where: { roles: { in: ['admin'] } },
      limit: 1,
      depth: 0,
      overrideAccess: true,
    })
    const admin = docs[0]
    if (!admin) throw new Error('there is no admin account to do it as')
    const searchSlug = 'search'
    const endpoint = payload.collections[searchSlug]?.config.endpoints
    const reindex = Array.isArray(endpoint)
      ? endpoint.find((e) => e.path === '/reindex')
      : undefined
    if (!reindex) throw new Error("the search plugin's reindex wasn't found")
    const reindexReq = await createLocalReq(
      { user: { ...admin, collection: 'users' } as never },
      payload,
    )
    reindexReq.json = async () => ({ collections: SEARCH_COLLECTIONS })
    const response = await reindex.handler(reindexReq)
    if (!response.ok) throw new Error(`the reindex answered ${response.status}`)
    // It answers yes even when a collection failed, so count: one result per published document
    let published = 0
    for (const slug of SEARCH_COLLECTIONS) {
      const collection = slug as CollectionSlug
      published += (
        await payload.count({ collection, where: { _status: { equals: 'published' } } })
      ).totalDocs
    }
    const { totalDocs } = await payload.count({ collection: searchSlug })
    if (totalDocs !== published) {
      throw new Error(`it made ${totalDocs} results for ${published} published documents`)
    }
    log(`Search results made again from the ${SEARCH_COLLECTIONS.join(', ')}: ${totalDocs}`)
    return EXIT.copied
  } catch (err) {
    log(
      `The copy is in, but the search results couldn't be made again (${describeError(err)}). ` +
        'Rebuild them from the admin: Search, then Reindex.',
    )
    return EXIT.searchNotRebuilt
  }
}
