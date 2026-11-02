/**
 * Copies everything the site keeps in MongoDB (Cosmos DB) into an empty PostgreSQL database, for
 * the move to PostgreSQL (the "Move database" workflow runs it). It only reads MongoDB, and writes
 * PostgreSQL in one transaction: if anything fails, PostgreSQL is left as it was. Each document
 * takes a few round trips to the database, so the whole site takes a while: tens of minutes from
 * GitHub's runners to Azure.
 *
 *   MONGO_URL=mongodb://... DATABASE_URL=postgres://... PAYLOAD_SECRET=... NODE_ENV=production \
 *     pnpm payload run scripts/copy-mongo-to-postgres.ts -- [--replace] [--dry-run]
 *
 * MONGO_URL     MongoDB to copy from. A read-only key does. Its database is the one the URL
 *               names (".../cbc?ssl=true..."), or --mongo-database's.
 * DATABASE_URL  PostgreSQL to copy into, as the site would use it (postgres://...). Its tables are
 *               made first from src/migrations, if it has none.
 * PAYLOAD_SECRET  Any value: Payload needs one to start, but the copy signs nothing.
 * NODE_ENV      production, as on the site. Otherwise Payload also starts rewriting
 *               src/payload-types.ts in the background, as it does whenever it starts in development.
 *
 * Everything after `--` reaches the script; `payload run` drops flags before it. Payload loads
 * .env, but variables that are already set win.
 *
 *   --replace             Empty PostgreSQL first if it has documents. Without it, a PostgreSQL that
 *                         has any is left alone (exit 3): after the switch, that's the live site.
 *   --dry-run             Copy everything, check the counts, then undo it all. Where a copy stops
 *                         at the first document PostgreSQL turns away, this lists them all.
 *   --mongo-database NAME The MongoDB database, if MONGO_URL doesn't name one.
 *   --batch-size N        Documents read from MongoDB at a time (default 100).
 *
 * Every document gets a new number id (1, 2, 3... in each collection, oldest first) and every
 * reference to it changes to match (src/database/remap.ts); references to documents that had been
 * deleted are taken out, and a document that can't do without one (a voiceprint of a deleted
 * recording, a submission of a deleted form, publishing scheduled for a deleted sermon) is left
 * out and counted. Passwords keep working: their hashes are copied as they are. Sermons keep the
 * guid podcast apps know them by, and recordings their addresses on the site. Not copied: who had
 * what open, Payload's scratch space and migration records, finished background jobs, admin
 * preferences that name a document, and the search results, which are made again from the posts
 * at the end.
 *
 * It prints each collection's count in MongoDB and what was copied, and never a setting's value.
 * Exit codes:
 *   0  Copied; every count matches.
 *   1  Something failed, e.g. a document PostgreSQL turned away. PostgreSQL is as it was (but has
 *      its tables now).
 *   2  Run the wrong way: a setting or option is missing or wrong.
 *   3  PostgreSQL already has documents and --replace wasn't given. Nothing changed.
 *   4  The counts differ, e.g. MongoDB changed during the copy. PostgreSQL is as it was.
 *   5  Copied, but the search results couldn't be made again: reindex from the admin.
 */
import { MongoClient } from 'mongodb'
import { getPayload, type Payload } from 'payload'
import { parseArgs } from 'util'

import { CopyStop, EXIT, copyMongoToPostgres, describeError } from '@/database/copy'
import { mongoSource } from '@/database/mongoSource'
import { redact } from '@/sermons/importMapping'

// Every printed line goes through this: no URL, password or key ever reaches the log, which may be
// public
const secrets = new Set<string>()
for (const url of [process.env.MONGO_URL, process.env.DATABASE_URL]) {
  if (!url) continue
  secrets.add(url)
  for (const [, password] of url.matchAll(/:\/\/[^:/@]*:([^@]+)@/g)) {
    secrets.add(password)
    try {
      secrets.add(decodeURIComponent(password))
    } catch {
      // Not encoded
    }
  }
}
const hide = (text: string) => {
  let out = redact(text)
  for (const secret of [...secrets].sort((a, b) => b.length - a.length)) {
    if (secret.length >= 4) out = out.split(secret).join('***')
  }
  return out
}
const say = (line: string) => console.log(hide(line))

/**
 * Payload's own warnings and errors, a line each, with only what describeError lets through: an
 * error from a failed query quotes the query's values, which could be anyone's details.
 */
function payloadLog(line: string) {
  let text = line
  try {
    const entry = JSON.parse(line) as { level?: number; msg?: string; err?: unknown }
    const level = (entry.level ?? 0) >= 50 ? 'Error' : 'Warning'
    const why = entry.err ? ` (${describeError(entry.err)})` : ''
    text = `${level} from Payload: ${entry.msg ?? ''}${why}\n`
  } catch {
    // Not one of its JSON lines
  }
  process.stderr.write(hide(text))
}

function stop(message: string, code: number): never {
  console.error(hide(message))
  process.exit(code)
}

let args
try {
  ;({ values: args } = parseArgs({
    args: process.argv.slice(2),
    options: {
      replace: { type: 'boolean', default: false },
      'dry-run': { type: 'boolean', default: false },
      'mongo-database': { type: 'string' },
      'batch-size': { type: 'string', default: '100' },
    },
  }))
} catch (err) {
  stop(`${(err as Error).message}. See scripts/copy-mongo-to-postgres.ts.`, EXIT.usage)
}

const mongoURL = process.env.MONGO_URL ?? ''
const postgresURL = process.env.DATABASE_URL ?? ''
const batchSize = Number(args['batch-size'])
if (!/^mongodb(\+srv)?:\/\//.test(mongoURL)) {
  stop('Set MONGO_URL to the MongoDB to copy from (mongodb://...).', EXIT.usage)
}
if (!/^postgres(ql)?:\/\//.test(postgresURL)) {
  stop('Set DATABASE_URL to the PostgreSQL to copy into (postgres://...).', EXIT.usage)
}
if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 1000) {
  stop('--batch-size takes a number from 1 to 1000.', EXIT.usage)
}
// The database is the URL's path: mongodb://user:password@host:port/<database>?options
const mongoDatabase =
  args['mongo-database'] || /^mongodb(?:\+srv)?:\/\/[^/]+\/([^?/]+)/.exec(mongoURL)?.[1]
if (!mongoDatabase) {
  stop(
    "MONGO_URL doesn't name a database: put it in the URL (.../cbc?...) or pass " +
      '--mongo-database cbc.',
    EXIT.usage,
  )
}

// Payload on PostgreSQL, with its tables made only by the migrations (the copy runs them), never
// by the development push a database on this computer would otherwise get
process.env.PAYLOAD_MIGRATING = 'true'

let code: number = EXIT.failed
let payload: Payload | undefined
const client = new MongoClient(mongoURL, { appName: 'cbc-copy-to-postgres' })
try {
  const { default: configPromise } = await import('@payload-config')
  const config = await configPromise
  payload = await getPayload({
    // Only Payload's warnings and errors, through payloadLog
    config: {
      ...config,
      logger: {
        options: { level: 'warn' },
        destination: { write: payloadLog },
      } as unknown as typeof config.logger,
    },
    // Its startup tasks expect the site's tables, which the copy makes first
    disableOnInit: true,
    key: 'copy-mongo-to-postgres',
  })
  await client.connect()
  say(`Copying from MongoDB (database ${mongoDatabase}) into PostgreSQL.`)
  code = await copyMongoToPostgres({
    payload,
    source: mongoSource(client.db(mongoDatabase)),
    replace: args.replace,
    dryRun: args['dry-run'],
    batchSize,
    log: say,
  })
} catch (err) {
  if (err instanceof CopyStop) {
    console.error(hide(err.message))
    code = err.code
  } else {
    console.error(hide(`The copy failed, so PostgreSQL is as it was: ${describeError(err)}`))
    if (/^Couldn't copy/.test((err as Error).message ?? '')) {
      console.error("A dry run (--dry-run) lists every document that can't be copied as it is.")
    }
    code = EXIT.failed
  }
} finally {
  await client.close().catch(() => {})
  await payload?.destroy().catch(() => {})
}
process.exit(code)
