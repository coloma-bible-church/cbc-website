/**
 * Imports the old Church Plant Media sermon archive: copies the recordings into the site's audio
 * storage, then creates the speakers, series, recordings and sermons in Payload. Safe to run
 * again: sermons are matched by their old id, speakers by name, series by title and recordings by
 * file name, and sermons imported before are left as editors have them unless --overwrite is
 * passed. The one exception: a sermon the import created without its recording, e.g. because its
 * copy failed, gets it once it's in storage, unless an editor has an unpublished draft of it (then
 * the import warns, and leaves it to them). Each run lists the sermons it gave a recording. New
 * sermons are published when the old site published them, and drafts otherwise.
 *
 * Taking a recording off an imported sermon on purpose is safe: the import only gives a sermon a
 * recording when none of its versions has had one, so it doesn't put it back, and a recording
 * stays with the sermon preached on its date even when that one's AUDIO_OVERRIDES entry takes it
 * off, so it doesn't move to another sermon either. Nor does the import copy a recording or make
 * it a document when no sermon will use it, so one that's also deleted under Sermon audio stays
 * out of storage. It warns about the sermon (audio-removed, or audio-not-linked when its versions
 * can't say, e.g. after Payload pruned old ones) until AUDIO_OVERRIDES[<its old id>] = null in
 * src/sermons/importMapping.ts settles it.
 *
 * That holds on MongoDB, which the site ran on until 2026-11-03. SQLite clears a recording deleted under Sermon
 * audio from every version that had it, so there the import only links a missing recording to a
 * sermon nobody has saved, unpublished or otherwise changed since it was created (and warns about
 * the rest), and a recording deleted while such a sermon still had it comes back on the next run
 * (see audioHistory). The admin turns that delete away, so it happens only outside it, e.g. straight
 * from the database.
 *
 * Deleting an imported sermon: add its old id to SKIP_LEGACY_IDS in src/sermons/importMapping.ts
 * before the next run, or that run creates it again. Each run lists the sermons it created, so
 * one that comes back stands out.
 *
 * With --old-site, every sermon and file page of the old admin is kept as an old-site record,
 * with the tags inside each recording, and the recordings no sermon uses are brought over too, so
 * editors can give them sermons. Deleting one of those under Sermon audio needs its name in
 * SKIP_RECORDINGS before the next run, which otherwise copies it again.
 *
 *   pnpm payload run scripts/import-sermons.ts -- \
 *     --old-site <cms-old-site.json from scripts/export-old-site.js> \
 *     --archive <folder with the old <id>.json audio records and recordings> \
 *     --azure-list <archive.tsv> [options]
 *
 * --old-site is all a run needs: it holds the sermons and each file's name and address. The older
 * inputs still work, and win where given: --export <cms-export.json> for the sermons, and
 * --new-audio <cms-new-audio.json> for audio records the archive doesn't have. --archive holds
 * local copies, whose lengths are read there, and --azure-list says which recordings the old
 * Azure account has, to copy them from there.
 *
 * Everything after `--` reaches the script; `payload run` drops flags before it. Payload loads .env,
 * but variables that are already set win, so set DATABASE_URL to pick the database.
 *
 *   --dry-run               Map everything and print a summary and a sample. No database or
 *                           storage access, and no writes.
 *   --limit N               Only the N oldest sermons. With --old-site, it neither keeps old-site
 *                           records nor brings over recordings that no sermon uses.
 *   --skip-audio-copy       Don't copy recordings into storage.
 *   --durations-from-local  Read recording lengths only from the local archive, never by
 *                           downloading. Recordings with no local copy are left without one.
 *   --overwrite             Put the old site's values back over sermons imported before, editors'
 *                           changes and unpublished drafts included. Never publishes or
 *                           unpublishes one. Never for the site itself, where speakers, dates and
 *                           recordings have been corrected since (scripts/run-on-site.sh refuses).
 *   --delay MS              Pause between database writes (default 250), to leave room for the
 *                           website. Busy responses are retried anyway.
 *
 * The warnings point out what the old site leaves unclear. Settle them by editing AUDIO_OVERRIDES,
 * SERVICE_OVERRIDES, SERIES_RENAMES and SKIP_LEGACY_IDS in src/sermons/importMapping.ts.
 *
 * Copying needs AZURE_AUDIO_CONNECTION_STRING (and AZURE_AUDIO_CONTAINER_NAME if it isn't
 * 'sermons'). Each recording is copied server side from the old Azure account when it's there,
 * otherwise from the old site.
 */
import { BlobServiceClient } from '@azure/storage-blob'
import configPromise from '@payload-config'
import { editorConfigFactory } from '@payloadcms/richtext-lexical'
import { existsSync, readFileSync, statSync } from 'fs'
import { parseFile } from 'music-metadata'
import { createRequire } from 'module'
import path from 'path'
import { getPayload, type Payload, type RichTextField } from 'payload'
import { getVersionsMax } from 'payload/shared'
import { parseArgs } from 'util'

import type { Sermon } from '@/payload-types'
import { audioMetadataFromUrl } from '@/sermons/audioDuration'
import {
  audioHistory,
  audioMimeType,
  audioMissing,
  audioUse,
  audioWarning,
  checkAudioRecord,
  cleanText,
  existingSermonWrite,
  idRanges,
  importContext,
  isThrottled,
  keepsDeletedIds,
  newSermon,
  outlineToLexical,
  planAudioDocs,
  planImport,
  planSlugs,
  recordingsInUse,
  redact,
  seriesKey,
  SKIP_RECORDINGS,
  tooManyCopiesFailed,
  unusedRecordings,
  VERSION_SELECT,
  type AudioHistory,
  type AudioUse,
  type CmsAudio,
  type CmsExport,
  type ImportWarning,
  type PlannedSermon,
  type SermonData,
  type WarningKind,
} from '@/sermons/importMapping'
import {
  cmsExportOf,
  fileTagsOf,
  oldFileIds,
  oldSiteRecords,
  sermonFileNames,
  type OldSiteExport,
  type OldSiteRecord,
} from '@/sermons/oldSite'
import { kebab, sermonSlug } from '@/sermons/services'

const OLD_AZURE = 'https://cbcpublic.blob.core.windows.net/public/audio/'
const OLD_SITE = 'https://cpmfiles1.com/colomabible.org/'
// File names never change once imported, so browsers and podcast apps can cache for good
const CACHE_CONTROL = 'public, max-age=31536000, immutable'
const COPY_CONCURRENCY = 6
const DURATION_CONCURRENCY = 4
const MAX_ATTEMPTS = 8

const { values: args } = parseArgs({
  args: process.argv.slice(2),
  options: {
    export: { type: 'string' },
    archive: { type: 'string' },
    'new-audio': { type: 'string' },
    'azure-list': { type: 'string' },
    'old-site': { type: 'string' },
    'dry-run': { type: 'boolean', default: false },
    limit: { type: 'string' },
    'skip-audio-copy': { type: 'boolean', default: false },
    'durations-from-local': { type: 'boolean', default: false },
    overwrite: { type: 'boolean', default: false },
    delay: { type: 'string', default: '250' },
  },
})

if (!args.export && !args['old-site']) {
  throw new Error(
    'Pass --old-site <cms-old-site.json> or --export <cms-export.json> (and --archive, ' +
      '--azure-list) after `--`: pnpm payload run scripts/import-sermons.ts -- --old-site ...',
  )
}
const limit = args.limit === undefined ? undefined : Number(args.limit)
const delay = Number(args.delay)
if ((limit !== undefined && !(limit > 0)) || !(delay >= 0)) {
  throw new Error('--limit and --delay take a number')
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))
const readJSON = <T>(file: string): T => JSON.parse(readFileSync(file, 'utf8')) as T
const errorText = (err: unknown) =>
  redact(err instanceof Error ? (err.stack ?? err.message) : String(err))

async function eachLimit<T>(items: T[], concurrency: number, fn: (item: T) => Promise<void>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) await fn(items[next++])
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length) }, worker))
}

const backoff = (attempt: number) => Math.min(30_000, 500 * 2 ** attempt)

/** Runs a database call, waiting and retrying while Cosmos DB is too busy for it */
async function retrying<T>(fn: (attempt: number) => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn(attempt)
    } catch (err) {
      if (!isThrottled(err) || attempt >= MAX_ATTEMPTS) throw err
      await sleep(backoff(attempt))
    }
  }
}

/**
 * Creates a document, retrying while Cosmos DB is busy. An attempt that timed out may have saved
 * it after all, so later attempts look for it first.
 */
const createOnce = <T>(find: () => Promise<T | undefined>, create: () => Promise<T>) =>
  retrying(async (attempt) => (attempt > 1 ? await find() : undefined) ?? (await create()))

/** Where DATABASE_URL points, without credentials */
function databaseName(url = '') {
  if (url.startsWith('file:')) return url
  try {
    const { protocol, hostname } = new URL(url)
    return `${protocol}//${hostname}`
  } catch {
    return '(unreadable DATABASE_URL)'
  }
}

// --- Inputs

// The old site's export, which can stand in for cms-export.json and the audio records too
const oldSite = args['old-site'] ? readJSON<OldSiteExport>(args['old-site']) : undefined
const fromOldSite = oldSite && cmsExportOf(oldSite)
const data = args.export ? readJSON<CmsExport>(args.export) : fromOldSite!.data
const newAudio = args['new-audio'] ? readJSON<Record<string, CmsAudio>>(args['new-audio']) : {}

// Recordings in the old Azure account, by file name, with their sizes
const oldBlobs = new Map<string, number>()
if (args['azure-list']) {
  for (const line of readFileSync(args['azure-list'], 'utf8').split(/\r?\n/)) {
    const [name, size] = line.split('\t')
    const fileName = /^audio\/([^/]+)$/.exec(name ?? '')?.[1]
    if (fileName && Number(size) > 0) oldBlobs.set(fileName, Number(size))
  }
}

function findAudio(audioId: string): CmsAudio | undefined {
  // Ids are numbers; anything else never becomes a path
  if (!/^\d+$/.test(audioId)) return undefined
  const record = args.archive && path.join(args.archive, `${audioId}.json`)
  if (record && existsSync(record)) return readJSON<CmsAudio>(record)
  return newAudio[`audio/${audioId}.json`] ?? fromOldSite?.audio.get(audioId)
}

const plan = planImport(data, findAudio)
const sermons = plan.sermons.slice(0, limit)
const warnings: ImportWarning[] = plan.warnings.filter(
  (w) => w.legacyId === undefined || sermons.some((s) => s.legacyId === w.legacyId),
)
const warn = (kind: WarningKind, message: string, legacyId?: number) =>
  warnings.push({ kind, legacyId, message })

type Recording = {
  fileName: string
  mimeType: string
  legacyIds: number[]
  localPath?: string
  source: string
  /** Bytes, when known before copying */
  size?: number
}

function toRecording(a: Pick<Recording, 'fileName' | 'mimeType' | 'legacyIds'>): Recording {
  const local = args.archive ? path.join(args.archive, a.fileName) : undefined
  const localPath = local && existsSync(local) ? local : undefined
  const oldSize = oldBlobs.get(a.fileName)
  return {
    ...a,
    localPath,
    source: `${oldSize ? OLD_AZURE : OLD_SITE}${encodeURIComponent(a.fileName)}`,
    size: oldSize ?? (localPath ? statSync(localPath).size : undefined),
  }
}

const recordings: Recording[] = [...plan.audio.values()]
  .filter((a) => a.legacyIds.some((id) => sermons.some((s) => s.legacyId === id)))
  .map(toRecording)

// Everything the old admin shows, kept as old-site records, and the recordings none of its
// sermons gives as its audio, which are brought over too. Those a sermon gives stay with the
// sermons above, so one taken off and deleted stays out.
const oldRecords = oldSite ? oldSiteRecords(oldSite) : []
const oldFiles = oldSite ? oldFileIds(oldSite) : new Map<string, number>()
const keepOldSite = oldSite !== undefined && limit === undefined
const givenToSermons = new Set([
  ...plan.audio.keys(),
  ...Object.values(data.details).flatMap((d) => {
    try {
      const found = d.audioId ? checkAudioRecord(findAudio(d.audioId)) : undefined
      return found && 'fileName' in found ? [found.fileName] : []
    } catch {
      // An unreadable audio record; planImport has warned about it
      return []
    }
  }),
  ...(oldSite ? sermonFileNames(oldSite) : []),
])
const otherRecordings: Recording[] = keepOldSite
  ? unusedRecordings(oldFiles, givenToSermons).map(({ fileName }) =>
      toRecording({ fileName, mimeType: audioMimeType(fileName), legacyIds: [] }),
    )
  : []
// Recordings no sermon uses whose names the import can't use (plain names, MP3 or M4A only)
if (keepOldSite) {
  const brought = new Set(otherRecordings.map((r) => r.fileName))
  const skipped = new Set(SKIP_RECORDINGS.map((name) => name.toLowerCase()))
  for (const [name, oldId] of oldFiles) {
    if (
      /\.(mp3|m4a|m4b|mp4|wav|wma|aac|ogg|flac)$/i.test(name) &&
      !givenToSermons.has(name) &&
      !brought.has(name) &&
      !skipped.has(name.toLowerCase())
    ) {
      warn('recording-left-out', `old file ${oldId}, ${name}, isn't a plain MP3 or M4A name`)
    }
  }
}

// --- Outlines: converted with the outline field's own editor config

const config = await configPromise
const outlineField = config.collections
  .find((c) => c.slug === 'sermons')
  ?.fields.find((f) => 'name' in f && f.name === 'outline') as RichTextField | undefined
if (!outlineField) throw new Error('The sermons collection has no outline field')
const editorConfig = editorConfigFactory.fromField({ field: outlineField })
// jsdom ships no types, and only the constructor is needed
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new (html: string) => { window: { document: Document } }
}

const outlines = new Map<number, Sermon['outline']>()
for (const s of sermons) {
  try {
    outlines.set(s.legacyId, outlineToLexical(s.outlineHtml, editorConfig, JSDOM))
  } catch (err) {
    outlines.set(s.legacyId, null)
    warn('outline', `couldn't convert the outline (${String(err)}); left empty`, s.legacyId)
  }
}

// --- Summary helpers

const counts = <T>(items: T[]) => {
  const map = new Map<T, number>()
  for (const item of items) map.set(item, (map.get(item) ?? 0) + 1)
  return [...map].sort((a, b) => b[1] - a[1])
}

/** Warnings by kind, with sermons that share a message listed together */
function printWarnings() {
  const byKind = new Map<WarningKind, Map<string, (number | undefined)[]>>()
  for (const w of warnings) {
    const messages = byKind.get(w.kind) ?? new Map<string, (number | undefined)[]>()
    messages.set(w.message, [...(messages.get(w.message) ?? []), w.legacyId])
    byKind.set(w.kind, messages)
  }
  console.log(`\nWarnings: ${warnings.length}`)
  for (const [kind, messages] of byKind) {
    console.log(`  ${kind} (${[...messages.values()].flat().length})`)
    for (const [message, ids] of messages) {
      const which = ids.filter((id) => id !== undefined)
      const prefix = which.length
        ? `sermon${which.length > 1 ? 's' : ''} ${which.join(', ')}: `
        : ''
      console.log(`    ${prefix}${message}`)
    }
  }
}

function printPlan(slugs?: Map<number, string>) {
  console.log(
    `Export of ${data.exportedAt ?? '(unknown date)'}: ${plan.sermons.length} sermons` +
      (limit ? `, importing the oldest ${sermons.length}` : ''),
  )
  if (plan.skipped.length) {
    console.log(`Left out by SKIP_LEGACY_IDS: sermons ${idRanges(plan.skipped)}`)
  }
  const local = recordings.filter((r) => r.localPath).length
  const fromOld = recordings.filter((r) => r.source.startsWith(OLD_AZURE)).length
  console.log(
    `Recordings: ${recordings.length} (${local} in the local archive; ${fromOld} to copy from the ` +
      `old Azure account, ${recordings.length - fromOld} from the old site); ` +
      `${sermons.filter((s) => !s.audio).length} sermons without one`,
  )
  if (oldSite) {
    const sermonPages = oldRecords.filter((r) => r.kind === 'sermon').length
    console.log(
      `Old site export of ${oldSite.finished ?? oldSite.started ?? '(unknown date)'}: ` +
        `${sermonPages} sermon and ${oldRecords.length - sermonPages} file pages to keep; ` +
        `${otherRecordings.length} recordings no sermon gives as its audio to bring over` +
        (limit === undefined ? '' : ' (none with --limit)'),
    )
  }
  const speakers = counts(sermons.map((s) => s.speaker ?? '(none)'))
  console.log(`Speakers: ${speakers.map(([name, n]) => `${name} ${n}`).join(', ')}`)
  const series = counts(sermons.map((s) => s.series ?? '(none)'))
  console.log(`Series (${series.length}):`)
  for (const [title, n] of series) console.log(`  ${n.toString().padStart(4)}  ${title}`)
  console.log(
    `Series merges: ${plan.seriesMerges.map((m) => `"${m.from.join('", "')}" -> "${m.title}"`).join('; ') || 'none'}`,
  )
  console.log(
    `Services: ${counts(sermons.map((s) => s.service))
      .map(([service, n]) => `${service} ${n}`)
      .join(', ')}`,
  )
  const drafts = sermons.filter((s) => !s.published).length
  console.log(
    `On the old site: ${sermons.length - drafts} published, ${drafts} not (created as drafts)`,
  )
  const withOutline = sermons.filter((s) => outlines.get(s.legacyId)).length
  console.log(`Outlines: ${withOutline} converted`)
  if (slugs) {
    const suffixed = sermons.filter((s) => slugs.get(s.legacyId) !== sermonSlug(s.date, s.title))
    for (const s of suffixed) {
      const plain = sermonSlug(s.date, s.title)
      console.log(`Sermon ${s.legacyId} gets slug ${slugs.get(s.legacyId)}: ${plain} is taken`)
    }
  }
}

function sample(s: PlannedSermon, slug?: string) {
  const outline = outlines.get(s.legacyId)
  return {
    ...s,
    slug,
    outlineHtml: s.outlineHtml && `${s.outlineHtml.length} characters`,
    outline: outline ? `${outline.root.children.length} top-level nodes` : null,
  }
}

if (args['dry-run']) {
  const slugs = planSlugs(plan.sermons)
  printPlan(slugs)
  printWarnings()
  console.log('\nSample:')
  const picks = new Set([
    sermons[0],
    sermons.find((s) => s.passages.length > 1),
    sermons.find((s) => s.outlineHtml),
    sermons.find((s) => s.service === 'sunday-school'),
    sermons.find((s) => slugs.get(s.legacyId) !== sermonSlug(s.date, s.title)),
    sermons.at(-1),
  ])
  for (const s of picks) {
    if (s) console.log(JSON.stringify(sample(s, slugs.get(s.legacyId)), null, 2))
  }
  console.log('\nDry run: nothing written.')
  process.exit(0)
}

console.log(`Database: ${databaseName(process.env.DATABASE_URL)}`)

// --- Copying recordings into the site's storage

const copyFailed = new Set<string>()
const blobSizes = new Map<string, number>()
const copyStats = { copied: 0, present: 0, failed: 0 }

const container = process.env.AZURE_AUDIO_CONNECTION_STRING
  ? BlobServiceClient.fromConnectionString(
      process.env.AZURE_AUDIO_CONNECTION_STRING,
    ).getContainerClient(process.env.AZURE_AUDIO_CONTAINER_NAME || 'sermons')
  : undefined
if (!container && !args['skip-audio-copy']) {
  throw new Error(
    'Set AZURE_AUDIO_CONNECTION_STRING to copy the recordings, or pass --skip-audio-copy',
  )
}
// Never printed: with a SAS connection string the URL carries the token
const blobUrl = container && ((fileName: string) => container.getBlockBlobClient(fileName).url)

async function headSize(url: string) {
  const res = await fetch(url, { method: 'HEAD' })
  const length = Number(res.headers.get('content-length'))
  return res.ok && length > 0 ? length : undefined
}

/**
 * Copies the recordings the run uses into storage, before anything is written to the database.
 * Throws when most of them fail.
 */
async function copyRecordings(list: Recording[]) {
  if (!container || args['skip-audio-copy']) return
  console.log(
    `Copying ${list.length} recordings to container ${container.containerName} ` +
      `in storage account ${container.accountName}`,
  )
  await eachLimit(list, COPY_CONCURRENCY, async (r) => {
    try {
      const blob = container.getBlockBlobClient(r.fileName)
      const expected = r.size ?? (await headSize(r.source))
      let props = await blob.getProperties().catch((err: { statusCode?: number }) => {
        if (err.statusCode === 404) return undefined
        throw err
      })
      // A copy an earlier run started may still be going
      while (props?.copyStatus === 'pending') {
        await sleep(5000)
        props = await blob.getProperties()
      }
      if (!props || (expected !== undefined && props.contentLength !== expected)) {
        const poller = await blob.beginCopyFromURL(r.source, { intervalInMs: 3000 })
        const result = await poller.pollUntilDone()
        if (result.copyStatus !== 'success') {
          throw new Error(`copy ended ${result.copyStatus}`)
        }
        props = await blob.getProperties()
        copyStats.copied++
      } else {
        copyStats.present++
      }
      if (expected !== undefined && props.contentLength !== expected) {
        throw new Error(`copied ${props.contentLength} bytes, expected ${expected}`)
      }
      // Copying keeps the source's headers. Setting them replaces all of them, so pass the rest on.
      if (props.contentType !== r.mimeType || props.cacheControl !== CACHE_CONTROL) {
        await blob.setHTTPHeaders({
          blobContentType: r.mimeType,
          blobCacheControl: CACHE_CONTROL,
          blobContentMD5: props.contentMD5,
          blobContentDisposition: props.contentDisposition,
          blobContentEncoding: props.contentEncoding,
          blobContentLanguage: props.contentLanguage,
        })
      }
      if (props.contentLength) blobSizes.set(r.fileName, props.contentLength)
    } catch (err) {
      copyFailed.add(r.fileName)
      copyStats.failed++
      const reason = redact(err instanceof Error ? err.message : String(err))
      warn('copy', `couldn't copy ${r.fileName} from ${r.source}: ${reason}`)
    }
  })

  if (tooManyCopiesFailed({ attempted: list.length, failed: copyStats.failed })) {
    for (const w of warnings.filter((w) => w.kind === 'copy').slice(0, 5)) {
      console.error(`  ${w.message}`)
    }
    throw new Error(
      `${copyStats.failed} of ${list.length} recordings couldn't be copied, so nothing ` +
        'was written. Check AZURE_AUDIO_CONNECTION_STRING and AZURE_AUDIO_CONTAINER_NAME.',
    )
  }
}

// --- Payload

const payload: Payload = await getPayload({ config })
// Without revalidation (it needs Next.js) or the duplicate checks, and with a new context each
// time: see importContext
const asImport = () => ({ overrideAccess: true, depth: 0, context: importContext() }) as const
// How many versions of a sermon Payload keeps; 0 is all of them
const maxVersions = getVersionsMax(payload.collections.sermons.config) || Infinity

try {
  await run()
} finally {
  await payload.destroy()
}

async function run() {
  const stats = {
    speakers: { created: 0, existing: 0 },
    series: { created: 0, existing: 0 },
    audio: { created: 0, completed: 0, existing: 0, noLength: 0, oldIds: 0 },
    oldSiteRecords: { created: 0, updated: 0, unchanged: 0, failed: 0 },
    sermons: {
      created: 0,
      updated: 0,
      repaired: 0,
      linked: 0,
      unchanged: 0,
      skipped: 0,
      failed: 0,
    },
  }

  const sermonSelect = {
    title: true,
    date: true,
    service: true,
    speaker: true,
    series: true,
    passages: true,
    audio: true,
    description: true,
    outline: true,
    legacyId: true,
    slug: true,
    _status: true,
  } as const
  const existingSermons = (
    await retrying(() =>
      payload.find({
        collection: 'sermons',
        depth: 0,
        pagination: false,
        select: sermonSelect,
        overrideAccess: true,
      }),
    )
  ).docs
  const byLegacyId = new Map(
    existingSermons.filter((d) => d.legacyId != null).map((d) => [d.legacyId!, d]),
  )
  // Each sermon's latest version, which is what the admin lists and edits
  const latestVersions = await retrying(() =>
    payload.find({
      collection: 'sermons',
      draft: true,
      depth: 0,
      pagination: false,
      select: VERSION_SELECT,
      overrideAccess: true,
    }),
  )
  const latestById = new Map(latestVersions.docs.map((d) => [String(d.id), d]))
  const slugs = planSlugs(plan.sermons, {
    imported: new Map([...byLegacyId].map(([id, d]) => [id, d.slug])),
    taken: existingSermons.filter((d) => d.legacyId == null).map((d) => d.slug),
  })
  printPlan(slugs)
  const stillThere = plan.skipped.filter((id) => byLegacyId.has(id))
  if (stillThere.length) {
    const one = stillThere.length === 1
    console.log(
      `${one ? 'Sermon' : 'Sermons'} ${idRanges(stillThere)} ${one ? 'is' : 'are'} in ` +
        'SKIP_LEGACY_IDS but still on the site; the import leaves ' +
        `${one ? 'it as it is' : 'them as they are'}`,
    )
  }
  // Only these get the speakers and series made below, so a re-run adds no empty ones
  const toWrite = args.overwrite ? sermons : sermons.filter((s) => !byLegacyId.has(s.legacyId))

  // The recordings that have documents, by file name
  const audioDocs = await retrying(() =>
    payload.find({
      collection: 'sermon-audio',
      depth: 0,
      pagination: false,
      select: { filename: true, filesize: true, duration: true, legacyId: true },
      overrideAccess: true,
    }),
  )
  const audioByName = new Map(audioDocs.docs.map((doc) => [doc.filename ?? '', doc]))

  // What each sermon does with its recording. One imported before that's missing it gets it only
  // when none of its versions has had one, so those sermons' versions are read first.
  const latestOf = (doc?: { id: number }) => doc && latestById.get(String(doc.id))
  const db = { keepsDeletedIds: keepsDeletedIds(payload.db.name) }
  const withoutAudio = sermons.flatMap((s) => {
    const existing = byLegacyId.get(s.legacyId)
    if (!s.audio || !existing || args.overwrite) return []
    return audioMissing(existing, latestOf(existing)) ? [existing] : []
  })
  const histories = new Map<number, AudioHistory>()
  for (let i = 0; i < withoutAudio.length; i += 100) {
    const chunk = withoutAudio.slice(i, i + 100)
    const { docs: versions } = await retrying(() =>
      payload.findVersions({
        collection: 'sermons',
        where: { parent: { in: chunk.map((doc) => doc.id) } },
        depth: 0,
        pagination: false,
        overrideAccess: true,
      }),
    )
    for (const doc of chunk) {
      const own = versions.filter((v) => String(v.parent) === String(doc.id))
      histories.set(doc.legacyId!, audioHistory(own, maxVersions, db))
    }
  }
  const uses = new Map<number, AudioUse>()
  for (const s of sermons) {
    if (!s.audio) continue
    const existing = byLegacyId.get(s.legacyId)
    const use = audioUse(existing, latestOf(existing), {
      docId: audioByName.get(s.audio)?.id,
      history: histories.get(s.legacyId),
      overwrite: args.overwrite,
    })
    uses.set(s.legacyId, use)
  }
  // Recordings no sermon will use are neither copied nor made documents, so one an editor took
  // off and deleted doesn't come back
  const { used, unused } = recordingsInUse(recordings, uses)
  const toCopy = [...used, ...otherRecordings]
  await copyRecordings(toCopy)

  // Speakers, matched by name
  const speakerKey = (name: string) => cleanText(name).toLowerCase()
  const speakerIds = new Map<string, Sermon['speaker']>()
  const speakerDocs = await retrying(() =>
    payload.find({
      collection: 'speakers',
      depth: 0,
      pagination: false,
      select: { name: true },
      overrideAccess: true,
    }),
  )
  for (const doc of speakerDocs.docs) speakerIds.set(speakerKey(doc.name), doc.id)
  for (const name of new Set(toWrite.flatMap((s) => s.speaker ?? []))) {
    if (speakerIds.has(speakerKey(name))) {
      stats.speakers.existing++
      continue
    }
    const doc = await createOnce(
      async () =>
        (
          await payload.find({
            collection: 'speakers',
            where: { name: { equals: name } },
            depth: 0,
            limit: 1,
            overrideAccess: true,
          })
        ).docs[0],
      () =>
        payload.create({
          collection: 'speakers',
          data: { name, slug: kebab(name) },
          ...asImport(),
        }),
    )
    speakerIds.set(speakerKey(name), doc.id)
    stats.speakers.created++
    await sleep(delay)
  }

  // Series, matched by title the same way the import merges them
  const seriesIds = new Map<string, Sermon['series']>()
  const seriesDocs = await retrying(() =>
    payload.find({
      collection: 'series',
      depth: 0,
      pagination: false,
      select: { title: true },
      overrideAccess: true,
    }),
  )
  for (const doc of seriesDocs.docs) seriesIds.set(seriesKey(doc.title), doc.id)
  for (const title of new Set(toWrite.flatMap((s) => s.series ?? []))) {
    if (seriesIds.has(seriesKey(title))) {
      stats.series.existing++
      continue
    }
    const doc = await createOnce(
      async () =>
        (
          await payload.find({
            collection: 'series',
            where: { title: { equals: title } },
            depth: 0,
            limit: 1,
            overrideAccess: true,
          })
        ).docs[0],
      () =>
        payload.create({
          collection: 'series',
          data: { title, slug: kebab(title) },
          ...asImport(),
        }),
    )
    seriesIds.set(seriesKey(title), doc.id)
    stats.series.created++
    await sleep(delay)
  }

  // Recordings. The files are already in storage, so the documents are written directly: an upload
  // through Payload would need the file itself.
  const findAudioDoc = async (fileName: string) =>
    (
      await payload.find({
        collection: 'sermon-audio',
        where: { filename: { equals: fileName } },
        depth: 0,
        limit: 1,
        select: { filename: true, filesize: true, duration: true },
        overrideAccess: true,
      })
    ).docs[0]
  const { ids: audioIds, todo } = planAudioDocs(toCopy, audioByName, copyFailed)
  stats.audio.existing = toCopy.filter(
    (r) => audioByName.has(r.fileName) && !todo.includes(r),
  ).length

  // Reading a length reads the file's tags too, which the old-site records keep
  const durations = new Map<string, number | undefined>()
  const fileTags = new Map<string, Record<string, unknown>>()
  console.log(`Reading the length of ${todo.length} recordings`)
  await eachLimit(todo, DURATION_CONCURRENCY, async (r) => {
    let duration: number | undefined
    if (r.localPath) {
      try {
        const metadata = await parseFile(r.localPath, { duration: true })
        duration = metadata.format.duration ? Math.round(metadata.format.duration) : undefined
        fileTags.set(r.fileName, fileTagsOf(metadata))
      } catch {
        // Reported below
      }
      if (!duration)
        warn('duration', `couldn't read the length of ${r.fileName}; it may be damaged`)
    } else if (args['durations-from-local']) {
      warn('duration', `${r.fileName} isn't in the local archive, so its length is unknown`)
    } else {
      const size = blobSizes.get(r.fileName) ?? r.size
      const url = blobUrl?.(r.fileName) ?? r.source
      const metadata = await audioMetadataFromUrl(url, r.mimeType, size)
      const seconds = metadata?.format.duration
      duration = seconds ? Math.round(seconds) : undefined
      if (metadata) fileTags.set(r.fileName, fileTagsOf(metadata))
      if (!duration) warn('duration', `couldn't read the length of ${r.fileName} from storage`)
    }
    durations.set(r.fileName, duration)
  })

  for (const r of todo) {
    const doc = audioByName.get(r.fileName)
    const filesize =
      blobSizes.get(r.fileName) ?? r.size ?? doc?.filesize ?? (await headSize(r.source))
    const duration = durations.get(r.fileName) ?? doc?.duration ?? null
    if (duration === null) stats.audio.noLength++
    if (doc) {
      if (duration === doc.duration && filesize === doc.filesize) continue
      await retrying(() =>
        payload.db.updateOne({
          collection: 'sermon-audio',
          id: doc.id,
          data: { duration, filesize },
        }),
      )
      stats.audio.completed++
    } else {
      const now = new Date().toISOString()
      const created = await createOnce(
        () => findAudioDoc(r.fileName),
        () =>
          payload.db.create({
            collection: 'sermon-audio',
            data: {
              filename: r.fileName,
              mimeType: r.mimeType,
              filesize: filesize ?? null,
              duration,
              legacyId: oldFiles.get(r.fileName) ?? null,
              // What its address is made from, which the field's hook gives a recording saved
              // through Payload (recordingPublicId)
              publicId: globalThis.crypto.randomUUID(),
              createdAt: now,
              updatedAt: now,
            },
          }),
      )
      audioIds.set(r.fileName, created.id as number)
      stats.audio.created++
    }
    await sleep(delay)
  }

  // Each recording's old file id, which links it to its old-site record
  for (const doc of keepOldSite ? audioDocs.docs : []) {
    const legacyId = oldFiles.get(doc.filename ?? '')
    if (legacyId === undefined || doc.legacyId === legacyId) continue
    await retrying(() =>
      payload.db.updateOne({ collection: 'sermon-audio', id: doc.id, data: { legacyId } }),
    )
    stats.audio.oldIds++
    await sleep(delay)
  }

  // Sermons
  const findByLegacyId = async (legacyId: number) =>
    (
      await payload.find({
        collection: 'sermons',
        where: { legacyId: { equals: legacyId } },
        depth: 0,
        limit: 1,
        select: sermonSelect,
        overrideAccess: true,
      })
    ).docs[0]
  const findLatestVersion = async (id: number) =>
    (
      await payload.find({
        collection: 'sermons',
        draft: true,
        where: { id: { equals: id } },
        depth: 0,
        limit: 1,
        select: VERSION_SELECT,
        overrideAccess: true,
      })
    ).docs[0]

  type Result = keyof typeof stats.sermons
  // Sermons imported before that this run gives a recording, or the version they were missing
  const linkedIds: number[] = []
  const versionSavedIds = new Set<number>()
  async function importSermon(s: PlannedSermon, d: SermonData): Promise<Result> {
    const imported = byLegacyId.has(d.legacyId)
    return retrying(async (attempt): Promise<Result> => {
      // After a failed attempt the sermon may exist without its version: Cosmos DB has no
      // transactions here. Look again, and finish it with an update.
      const existing = attempt === 1 ? byLegacyId.get(d.legacyId) : await findByLegacyId(d.legacyId)
      if (!existing) {
        const slug = slugs.get(s.legacyId)!
        const doc = await payload.create({
          collection: 'sermons',
          data: newSermon(d, slug, s.published),
          ...asImport(),
        })
        if (doc.slug !== slug) warn('slug', `got slug ${doc.slug}, expected ${slug}`, d.legacyId)
        return 'created'
      }

      const latest =
        attempt === 1 ? latestById.get(String(existing.id)) : await findLatestVersion(existing.id)
      const history = histories.get(d.legacyId)
      const write = existingSermonWrite(existing, latest, d, args.overwrite, history)
      if (write.action === 'none') {
        if (!imported) return 'created'
        return args.overwrite ? 'unchanged' : 'skipped'
      }
      // A save writes a new latest version from what's sent, with the sermon's status; linking a
      // recording sends only that, and Payload keeps the rest of the latest version
      await payload.update({
        collection: 'sermons',
        id: existing.id,
        data: write.data,
        ...asImport(),
      })
      if (!imported) return 'created'
      if (write.action === 'save') versionSavedIds.add(d.legacyId)
      if (write.action === 'link-audio' || write.linksAudio) linkedIds.push(d.legacyId)
      if (write.action === 'link-audio') return 'linked'
      return write.changed.length ? 'updated' : 'repaired'
    })
  }

  console.log(`Importing ${sermons.length} sermons`)
  const createdIds: number[] = []
  for (const [i, s] of sermons.entries()) {
    const d: SermonData = {
      title: s.title,
      date: s.date,
      service: s.service,
      speaker: s.speaker ? (speakerIds.get(speakerKey(s.speaker)) ?? null) : null,
      series: s.series ? (seriesIds.get(seriesKey(s.series)) ?? null) : null,
      passages: s.passages,
      audio: s.audio ? (audioIds.get(s.audio) ?? null) : null,
      description: s.description ?? null,
      outline: outlines.get(s.legacyId) ?? null,
      legacyId: s.legacyId,
    }
    try {
      const result = await importSermon(s, d)
      stats.sermons[result]++
      if (result === 'created') createdIds.push(s.legacyId)
      if (result !== 'unchanged' && result !== 'skipped') await sleep(delay)
    } catch (err) {
      stats.sermons.failed++
      console.error(`Sermon ${s.legacyId} (${s.title}) failed: ${errorText(err)}`)
    }
    if ((i + 1) % 50 === 0) console.log(`  ${i + 1} of ${sermons.length}`)
  }
  // Sermons left without their recording on purpose, or because the import can't tell. Every
  // recording with a document counts, the ones this run left out included.
  const docIds = new Map<string, unknown>([
    ...[...audioByName].map(([fileName, doc]) => [fileName, doc.id] as const),
    ...audioIds,
  ])
  for (const s of sermons) {
    const w = audioWarning(
      s,
      uses.get(s.legacyId),
      histories.get(s.legacyId),
      docIds,
      versionSavedIds.has(s.legacyId),
    )
    if (w) warnings.push(w)
  }

  printWarnings()
  console.log('\nSummary')
  if (process.env.AZURE_AUDIO_CONNECTION_STRING && !args['skip-audio-copy']) {
    console.log(
      `  Recordings copied: ${copyStats.copied}, already there: ${copyStats.present}, ` +
        `failed: ${copyStats.failed}`,
    )
  }
  console.log(`  Speakers: ${stats.speakers.created} created, ${stats.speakers.existing} existing`)
  console.log(`  Series: ${stats.series.created} created, ${stats.series.existing} existing`)
  console.log(
    `  Recording documents: ${stats.audio.created} created, ${stats.audio.completed} completed, ` +
      `${stats.audio.existing} existing, ${stats.audio.oldIds} given their old id; ` +
      `${stats.audio.noLength} without a length`,
  )
  if (otherRecordings.length) {
    const added = otherRecordings.filter(
      (r) => !audioByName.has(r.fileName) && audioIds.has(r.fileName),
    )
    console.log(
      `  Recordings no sermon gives as its audio: ${otherRecordings.length}, ` +
        `${added.length} of them new in this run${added.length ? `: ${added.map((r) => r.fileName).join(', ')}` : ''}`,
    )
  }
  if (unused.length) {
    const names = (list: Recording[]) => list.map((r) => r.fileName).join(', ')
    const withoutDoc = unused.filter((r) => !audioByName.has(r.fileName))
    const withDoc = unused.filter((r) => audioByName.has(r.fileName))
    const one = unused.length === 1
    console.log(
      `  Left out ${unused.length} recording${one ? '' : 's'} no sermon uses in this run, without ` +
        `copying ${one ? 'it' : 'them'}:`,
    )
    if (withoutDoc.length) console.log(`    no document made for ${names(withoutDoc)}`)
    if (withDoc.length) console.log(`    documents left as they are for ${names(withDoc)}`)
  }
  const s = stats.sermons
  console.log(
    `  Sermons: ${s.created} created, ${s.updated} updated, ${s.repaired} given their missing ` +
      `version, ${linkedIds.length} given their missing recording, ${s.unchanged} unchanged, ` +
      `${s.skipped} imported before and left alone` +
      `${args.overwrite ? '' : ' (--overwrite updates them)'}, ${s.failed} failed`,
  )
  console.log(`  Created in this run: ${createdIds.length ? idRanges(createdIds) : 'none'}`)
  if (createdIds.length && byLegacyId.size) {
    console.log(
      '    If one of these was deleted on purpose, delete it again and add its id to ' +
        'SKIP_LEGACY_IDS in src/sermons/importMapping.ts.',
    )
  }
  console.log(`  Linked recordings: ${linkedIds.length ? idRanges(linkedIds) : 'none'}`)
  // Last, so a long or failed run of it can't hide what was imported
  if (keepOldSite) {
    console.log('')
    await keepOldSiteRecords(fileTags, stats.oldSiteRecords)
    const r = stats.oldSiteRecords
    console.log(
      `  Old-site records: ${r.created} created, ${r.updated} updated, ${r.unchanged} unchanged, ` +
        `${r.failed} failed`,
    )
  }
  console.log(
    '  Public pages and the podcast refresh within an hour; redeploy ' +
      '(gh workflow run "Deploy to Azure") to refresh them now.',
  )
  if (s.failed) throw new Error(`${s.failed} sermons failed; the rest were imported`)
  if (stats.oldSiteRecords.failed) {
    throw new Error(`${stats.oldSiteRecords.failed} old-site records failed; run it again`)
  }
}

/**
 * Keeps every page of the old site's export as an old-site record, with the tags inside each
 * recording: tags is what this run read while reading lengths, and the rest are read here. Records
 * are only ever created or brought up to date, never deleted, so one stays after the old site
 * loses its page.
 */
async function keepOldSiteRecords(
  tags: Map<string, Record<string, unknown>>,
  stats: { created: number; updated: number; unchanged: number; failed: number },
) {
  console.log(`Keeping ${oldRecords.length} old-site records`)
  const all = <T>(find: () => Promise<{ docs: T[] }>) => retrying(find).then((r) => r.docs)
  const saved = await all(() =>
    payload.find({
      collection: 'old-site-records',
      depth: 0,
      pagination: false,
      overrideAccess: true,
    }),
  )
  const sermonDocs = await all(() =>
    payload.find({
      collection: 'sermons',
      depth: 0,
      pagination: false,
      select: { legacyId: true },
      overrideAccess: true,
    }),
  )
  const audioDocs = await all(() =>
    payload.find({
      collection: 'sermon-audio',
      depth: 0,
      pagination: false,
      select: { filename: true, mimeType: true, filesize: true },
      overrideAccess: true,
    }),
  )
  const key = (r: Pick<OldSiteRecord, 'kind' | 'oldId'>) => `${r.kind} ${r.oldId}`
  const savedByKey = new Map(saved.map((doc) => [key(doc), doc]))
  const sermonIds = new Map(sermonDocs.map((doc) => [doc.legacyId, doc.id]))
  const audioByName = new Map(audioDocs.map((doc) => [doc.filename ?? '', doc]))

  // Tags for the recordings whose records have none, from the local archive or (unless
  // --durations-from-local) storage
  const untagged = new Set(
    oldRecords
      .filter((r) => r.kind === 'file' && audioByName.has(r.title) && !tags.has(r.title))
      .filter((r) => !savedByKey.get(key(r))?.fileTags)
      .map((r) => r.title),
  )
  console.log(`Reading the tags of ${untagged.size} recordings`)
  await eachLimit([...untagged], DURATION_CONCURRENCY, async (fileName) => {
    const local = args.archive ? path.join(args.archive, fileName) : undefined
    const doc = audioByName.get(fileName)
    try {
      const metadata =
        local && existsSync(local)
          ? await parseFile(local, { duration: false })
          : blobUrl &&
            !args['durations-from-local'] &&
            (await audioMetadataFromUrl(blobUrl(fileName), doc?.mimeType, doc?.filesize))
      if (metadata) tags.set(fileName, fileTagsOf(metadata))
    } catch {
      // Its record goes without; the next run tries again
    }
  })

  const findRecord = async (r: OldSiteRecord) =>
    (
      await payload.find({
        collection: 'old-site-records',
        where: { and: [{ kind: { equals: r.kind } }, { oldId: { equals: r.oldId } }] },
        depth: 0,
        limit: 1,
        overrideAccess: true,
      })
    ).docs[0]
  const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)
  for (const r of oldRecords) {
    const doc = savedByKey.get(key(r))
    const data = {
      kind: r.kind,
      oldId: r.oldId,
      title: r.title,
      sermon: r.kind === 'sermon' ? (sermonIds.get(r.oldId) ?? null) : null,
      recording: r.kind === 'file' ? (audioByName.get(r.title)?.id ?? null) : null,
      data: r.data,
      fileTags: r.kind === 'file' ? (tags.get(r.title) ?? doc?.fileTags ?? null) : null,
    }
    if (
      doc &&
      doc.title === data.title &&
      same(doc.sermon, data.sermon) &&
      same(doc.recording, data.recording) &&
      same(doc.data, data.data) &&
      same(doc.fileTags, data.fileTags)
    ) {
      stats.unchanged++
      continue
    }
    try {
      if (doc) {
        await retrying(() =>
          payload.update({ collection: 'old-site-records', id: doc.id, data, ...asImport() }),
        )
        stats.updated++
      } else {
        await createOnce(
          () => findRecord(r),
          () => payload.create({ collection: 'old-site-records', data, ...asImport() }),
        )
        stats.created++
      }
    } catch (err) {
      stats.failed++
      console.error(`Old-site record of ${r.kind} ${r.oldId} failed: ${errorText(err)}`)
    }
    await sleep(delay)
    const done = stats.created + stats.updated + stats.unchanged + stats.failed
    if (done % 200 === 0) console.log(`  ${done} of ${oldRecords.length}`)
  }
}
