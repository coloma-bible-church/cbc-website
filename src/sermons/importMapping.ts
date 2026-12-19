import {
  convertHTMLToLexical,
  type SanitizedServerEditorConfig,
} from '@payloadcms/richtext-lexical'
import type { RequestContext } from 'payload'

import { ACTIVITY_ACTOR } from '@/activity/context'
import { SKIP_DUPLICATE_CHECKS } from '@/collections/Sermons/hooks/preventDuplicates'
import { KEEP_SERMON_TIME } from '@/collections/Sermons/hooks/sermonTime'
import type { Sermon } from '@/payload-types'
import { findBook, type Passage } from './bible'
import { recordingDate } from './recordingDate'
import { fromLocal, SERVICES, sermonSlug, type Service } from './services'

// Mapping from the old Church Plant Media sermon archive to the sermons collection. Kept free of
// I/O so scripts/import-sermons.ts can be tested through it.

type CmsNumber = string | number | null | undefined

/** A passage as the old CMS exported it: numbers are strings, often empty */
export type CmsPassage = {
  book?: string
  start?: { chapter?: CmsNumber; verse?: CmsNumber }
  end?: { chapter?: CmsNumber; verse?: CmsNumber }
}

export type CmsSermon = {
  title?: string
  /** YYYY-MM-DD */
  date: string
  description?: string
  passages?: CmsPassage[]
  speaker?: string
  topic?: string
  series?: string
  audioId?: string
  tags?: string
  /** The outline, as HTML */
  content?: string
}

/** cms-export.json */
export type CmsExport = {
  exportedAt?: string
  list?: { id: string; status?: string }[]
  details: Record<string, CmsSermon>
}

/** The old site's audio/<audioId>.json */
export type CmsAudio = { fileName?: string; audioDownloadUrl?: string }

export type WarningKind =
  | 'no-audio'
  | 'not-audio'
  | 'audio-missing'
  | 'shared-audio'
  | 'audio-date-mismatch'
  | 'passage'
  | 'placeholder-passage'
  | 'service-guessed'
  | 'same-service'
  | 'moved-to-sunday'
  | 'not-sunday'
  | 'not-published'
  | 'outline'
  | 'duration'
  | 'copy'
  | 'slug'
  | 'audio-not-linked'
  | 'audio-removed'
  | 'recording-left-out'

export type ImportWarning = { kind: WarningKind; legacyId?: number; message: string }

/** Collapses runs of whitespace; the old titles often have double spaces */
export const cleanText = (text?: string | null) => (text ?? '').replace(/\s+/g, ' ').trim()

/** "31" and "31a" are verse 31, "" is no verse, anything else is NaN */
function cmsNumber(value: CmsNumber): number | undefined {
  const text = String(value ?? '').trim()
  if (!text) return undefined
  // Half-verse references (31a, 2b) keep the whole verse
  const m = /^(\d{1,3})\s*[ab]?$/i.exec(text)
  return m ? Number(m[1]) : NaN
}

function rawLabel(p: CmsPassage) {
  const part = (x?: { chapter?: CmsNumber; verse?: CmsNumber }) =>
    [x?.chapter, x?.verse].map((v) => String(v ?? '').trim()).join(':')
  return `${cleanText(p.book)} ${part(p.start)}–${part(p.end)}`
}

// No chapter in the Bible has more verses than Psalm 119
const MAX_VERSE = 176

/**
 * One passage from the old CMS. Problems drop the part that's wrong rather than the whole
 * passage: a chapter the book doesn't have leaves the whole book, a bad end leaves the start.
 */
export function mapPassage(p: CmsPassage): {
  passage?: Passage
  problem?: string
  /** A bare "Genesis", which is what the old CMS saved when no passage was picked */
  placeholder?: boolean
} {
  const label = rawLabel(p)
  const noNumbers = !/\d/.test(label)
  if (!cleanText(p.book) && noNumbers) return {}
  const book = findBook(cleanText(p.book))
  if (!book) return { problem: `unknown book in "${label}"` }
  // Its book list starts at Genesis: most of these are sermons on "Galatians 5" or "Psalm 1"
  if (book.code === 'Gen' && noNumbers) return { placeholder: true }

  const problems: string[] = []
  const read = (value: CmsNumber) => {
    const n = cmsNumber(value)
    if (Number.isNaN(n)) problems.push(`unreadable "${value}"`)
    return Number.isNaN(n) ? undefined : n
  }
  let sc = read(p.start?.chapter)
  let sv = read(p.start?.verse)
  let ec = read(p.end?.chapter)
  let ev = read(p.end?.verse)

  // A verse without a chapter: one-chapter books only have chapter 1, others take the end's
  if (sc === undefined && (sv !== undefined || ec !== undefined)) {
    sc = book.chapters === 1 ? 1 : ec
  }
  const result = (passage: Passage) => ({
    passage,
    problem: problems.length ? `${problems.join('; ')} in "${label}"` : undefined,
  })
  if (sc === undefined) {
    if (sv !== undefined || ev !== undefined) problems.push('verses without a chapter')
    return result({ book: book.code })
  }
  if (sc < 1 || sc > book.chapters) {
    problems.push(`${book.name} has no chapter ${sc}`)
    return result({ book: book.code })
  }
  if (sv !== undefined && (sv < 1 || sv > MAX_VERSE)) {
    problems.push(`no verse ${sv}`)
    sv = undefined
  }
  if (ev !== undefined && (ev < 1 || ev > MAX_VERSE)) {
    problems.push(`no verse ${ev}`)
    ev = undefined
  }
  if (ec !== undefined && ec > book.chapters) {
    problems.push(`${book.name} has no chapter ${ec}`)
    ec = undefined
    ev = undefined
  }
  // An end before the start is usually a mistyped chapter, so read the end as the same chapter
  if (ec !== undefined && ec < sc) {
    problems.push('ends before it starts')
    ec = undefined
  }
  if (ec === sc) ec = undefined
  if (ec === undefined && ev !== undefined) {
    if (sv === undefined) sv = 1
    if (ev < sv) {
      problems.push('ends before it starts')
      ev = undefined
    } else if (ev === sv) ev = undefined
  }
  return result({
    book: book.code,
    startChapter: sc,
    startVerse: sv ?? null,
    endChapter: ec ?? null,
    endVerse: ev ?? null,
  })
}

// The sermons collection's limit
const MAX_PASSAGES = 6

export function mapPassages(list: CmsPassage[] = []): {
  passages: Passage[]
  problems: string[]
  placeholder: boolean
} {
  const passages: Passage[] = []
  const problems: string[] = []
  const seen = new Set<string>()
  let placeholder = false
  for (const p of list) {
    const mapped = mapPassage(p)
    const { passage, problem } = mapped
    if (problem) problems.push(problem)
    if (mapped.placeholder) placeholder = true
    if (!passage) continue
    const key = JSON.stringify(passage)
    if (seen.has(key)) continue
    seen.add(key)
    passages.push(passage)
  }
  if (passages.length > MAX_PASSAGES) {
    problems.push(`only the first ${MAX_PASSAGES} of ${passages.length} passages kept`)
    passages.length = MAX_PASSAGES
  }
  return { passages, problems, placeholder }
}

/**
 * Which service a recording is from, going by the old file names ("9-6-26-a-m.mp3",
 * "2-8-26-ss-m-p-3.mp3" for Sunday School) and titles. Undefined when neither says.
 */
export function serviceFor(fileName: string | undefined, title: string): Service | undefined {
  const name = (fileName ?? '').toLowerCase()
  // A whole word of the name, so "ss" doesn't match inside "class"
  const word = (w: string) => new RegExp(`(^|[^a-z])${w}([^a-z]|$)`).test(name)
  if (/sunday-?school/.test(name) || word('ss') || /sunday school/i.test(title)) {
    return 'sunday-school'
  }
  if (word('p-m') || word('evening')) return 'evening'
  if (word('a-m') || word('morning')) return 'morning'
  return undefined
}

/**
 * Services to use instead of what the import reads or guesses, keyed by the old CMS's sermon id,
 * e.g. 746: 'evening'. Use it for the sermons the import warns about with service-guessed.
 */
export const SERVICE_OVERRIDES: Record<number, Service> = {}

/**
 * Recordings to use instead of the old CMS's, keyed by its sermon id: a file name to give a
 * sermon that recording, or null to import it without one, e.g. 509: null. The import otherwise
 * gives a recording that two sermons share to the one preached on the date in its name. Taking it
 * off that one here doesn't hand it to the other: give the other its file name for that. A sermon
 * imported before only gets the file named here with --overwrite, or when the import created it
 * without a recording and none of its versions has had one since.
 *
 * Taking a recording off an imported sermon in the admin is safe without an entry here: later runs
 * don't put it back, on that sermon or another, and don't copy it again if no other sermon uses it.
 * They warn about the sermon (audio-removed, or audio-not-linked when its versions can't say,
 * which on SQLite is any sermon saved since the import: see audioHistory) until its entry here is
 * null, which settles it.
 */
export const AUDIO_OVERRIDES: Record<number, string | null> = {}

/**
 * Sermons the import leaves out, by the old CMS's sermon id, as if the old site didn't have them,
 * e.g. 538 for one entered twice. Deleting a sermon the import created needs its id here before
 * the next run, which otherwise creates it again.
 */
export const SKIP_LEGACY_IDS: number[] = []

/**
 * Recordings that --old-site doesn't bring over although no sermon uses them, by file name.
 * Deleting one of those under Sermon audio needs its name here before the next run, which
 * otherwise copies it again. sample-audio.mp3 is Church Plant Media's own example; the others are
 * exact second uploads of recordings the site has.
 */
export const SKIP_RECORDINGS: string[] = [
  'sample-audio.mp3',
  // #537's 5-16-2021-a-m.mp3
  '5_16_21-a-m.mp3',
  // 9-8-19-a-m.mp3 and 9-8-19-p-m.mp3
  '9-8-19-a-m-copy.mp3',
  '9-8-19-p-m-copy.mp3',
]

/**
 * The old site's recordings that none of its sermons uses, from its export: one may never have been
 * given a sermon, or be the same sermon uploaded again. Each file name once, with its lowest old
 * id, leaving out SKIP_RECORDINGS and names the import can't use.
 */
export function unusedRecordings(
  files: Map<string, number>,
  planned: Set<string>,
  skip: string[] = SKIP_RECORDINGS,
): { fileName: string; oldId: number }[] {
  const skipped = new Set(skip.map((name) => name.toLowerCase()))
  return [...files]
    .filter(
      ([name]) => AUDIO_FILE.test(name) && !planned.has(name) && !skipped.has(name.toLowerCase()),
    )
    .map(([fileName, oldId]) => ({ fileName, oldId }))
    .sort((a, b) => a.oldId - b.oldId)
}

/**
 * The context the import writes with. Revalidation needs Next.js; the site picks up imported
 * sermons when it's next built or revalidated. The duplicate checks would turn away the old site's
 * duplicates, which the import keeps so editors can see and settle them. Its dates are kept as
 * sermonDates times them, a minute apart where several share a service. The activity log names it.
 *
 * A new one for each write: a Local API call given no req uses the context object it's passed as
 * its own, and the write's hooks note things in it, which a later write given the same object
 * would take as its own (see src/plugins/uploads.ts).
 */
export const importContext = (): RequestContext => ({
  disableRevalidate: true,
  [SKIP_DUPLICATE_CHECKS]: true,
  [KEEP_SERMON_TIME]: true,
  [ACTIVITY_ACTOR]: 'the sermon import',
})

export const serviceTime = (service: Service) =>
  SERVICES.find((s) => s.value === service)?.time ?? '12:00'

/**
 * When each sermon was preached: its day at its service's time. Sermons that share a
 * date and service are a minute apart, in legacy id order, so a date sort has no ties.
 */
export function sermonDates(
  sermons: { legacyId: number; day: string; service: Service }[],
): Map<number, string> {
  const groups = new Map<string, number[]>()
  for (const s of sermons) {
    const key = `${s.day} ${s.service}`
    groups.set(key, [...(groups.get(key) ?? []), s.legacyId])
  }
  const dates = new Map<number, string>()
  for (const s of sermons) {
    const group = [...groups.get(`${s.day} ${s.service}`)!].sort((a, b) => a - b)
    const start = fromLocal(s.day, serviceTime(s.service)).getTime()
    dates.set(s.legacyId, new Date(start + group.indexOf(s.legacyId) * 60_000).toISOString())
  }
  return dates
}

function suffixed(slug: string, suffix: string) {
  // sermonSlug is the date, a hyphen, and at most 80 characters of title
  const tail = slug.slice(11, 11 + 80 - suffix.length).replace(/-+$/, '')
  return `${slug.slice(0, 11)}${tail}${suffix}`
}

const SERVICE_SUFFIX: Partial<Record<Service, string>> = { morning: '-am', evening: '-pm' }

/**
 * Each sermon's slug. Sermons already imported keep theirs. A new one gets sermonSlug, or when
 * an earlier sermon (or another document) has that, -am / -pm for its service, then -2, -3...
 * The import creates each sermon with its slug and generateSlug: false, so the slug field keeps it.
 */
export function planSlugs(
  sermons: { legacyId: number; date: string; title: string; service: Service }[],
  existing: { imported?: Map<number, string>; taken?: Iterable<string> } = {},
): Map<number, string> {
  const used = new Set([...(existing.taken ?? []), ...(existing.imported?.values() ?? [])])
  const slugs = new Map<number, string>()
  const ordered = [...sermons].sort(
    (a, b) => a.date.localeCompare(b.date) || a.legacyId - b.legacyId,
  )
  for (const s of ordered) {
    let slug = existing.imported?.get(s.legacyId)
    if (!slug) {
      const base = sermonSlug(s.date, s.title)
      const service = SERVICE_SUFFIX[s.service]
      const candidates = [base, ...(service ? [suffixed(base, service)] : [])]
      for (let n = 2; candidates.every((c) => used.has(c)); n++) {
        candidates.push(suffixed(base, `-${n}`))
      }
      slug = candidates.find((c) => !used.has(c))!
    }
    used.add(slug)
    slugs.set(s.legacyId, slug)
  }
  return slugs
}

/**
 * Series titles to change before merging, keyed by the old CMS's title. Use it to merge series
 * seriesKey keeps apart, e.g. 'Book of Acts': 'Acts', or to rename one.
 */
export const SERIES_RENAMES: Record<string, string> = {}

/**
 * Titles that differ only in case, punctuation or a leading "The" are one series. "Book of Acts"
 * and "Acts" stay apart: the old site used them for two separate runs through Acts.
 */
export function seriesKey(title: string): string {
  return cleanText(title)
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .replace(/^the /, '')
}

/**
 * The series each old title belongs to. Titles with the same seriesKey merge under the one most
 * sermons use. Returns the mapping and the merges, so the import can print them.
 */
export function mergeSeries(
  titles: (string | undefined)[],
  renames: Record<string, string> = SERIES_RENAMES,
): { seriesFor: Map<string, string>; merges: { title: string; from: string[] }[] } {
  const renamed = (title: string) => cleanText(renames[title] ?? title)
  const counts = new Map<string, number>()
  for (const raw of titles) {
    const title = cleanText(raw)
    if (title) counts.set(renamed(title), (counts.get(renamed(title)) ?? 0) + 1)
  }
  const groups = new Map<string, string[]>()
  for (const title of counts.keys()) {
    const key = seriesKey(title)
    groups.set(key, [...(groups.get(key) ?? []), title])
  }
  const canonical = new Map<string, string>()
  for (const group of groups.values()) {
    const [best] = [...group].sort((a, b) => counts.get(b)! - counts.get(a)! || a.localeCompare(b))
    for (const title of group) canonical.set(title, best)
  }

  const seriesFor = new Map<string, string>()
  const merged = new Map<string, Set<string>>()
  for (const raw of titles) {
    const title = cleanText(raw)
    if (!title) continue
    const series = canonical.get(renamed(title))!
    seriesFor.set(title, series)
    if (title !== series) merged.set(series, (merged.get(series) ?? new Set()).add(title))
  }
  const merges = [...merged].map(([title, from]) => ({ title, from: [...from].sort() }))
  return { seriesFor, merges: merges.sort((a, b) => a.title.localeCompare(b.title)) }
}

// Plain names only: they become blob names and URLs
const AUDIO_FILE = /^[\w.-]+\.(mp3|m4a)$/i

/** The recording an audio record points to, or why there isn't one */
export function checkAudioRecord(
  record: CmsAudio | undefined,
): { fileName: string } | { kind: WarningKind; message: string } {
  if (!record) return { kind: 'audio-missing', message: 'its audio record is missing' }
  const fileName = cleanText(record.fileName)
  if (AUDIO_FILE.test(fileName)) return { fileName }
  if (/\.\w+$/.test(fileName) && !/\.(mp3|m4a)$/i.test(fileName)) {
    return { kind: 'not-audio', message: `its audio record is ${fileName}, not a recording` }
  }
  return {
    kind: 'audio-missing',
    message: `its audio record has an unusable file name "${fileName}"`,
  }
}

export const audioMimeType = (fileName: string) =>
  /\.m4a$/i.test(fileName) ? 'audio/mp4' : 'audio/mpeg'

export type PlannedSermon = {
  legacyId: number
  title: string
  /**
   * The day it was preached, YYYY-MM-DD: the old CMS's date, or the Sunday after for a Sunday
   * School class it dated the Saturday before
   */
  day: string
  /** When it was preached, as an ISO instant */
  date: string
  service: Service
  /** Whether the old site published it; the import creates the rest as drafts */
  published: boolean
  speaker?: string
  series?: string
  passages: Passage[]
  description?: string
  outlineHtml?: string
  /** The recording's file name */
  audio?: string
}

export type ImportPlan = {
  /** Oldest first */
  sermons: PlannedSermon[]
  /** Each recording once, with the sermons that use it */
  audio: Map<string, { fileName: string; mimeType: string; legacyIds: number[] }>
  seriesMerges: { title: string; from: string[] }[]
  /** The export's sermons that SKIP_LEGACY_IDS leaves out, by id */
  skipped: number[]
  warnings: ImportWarning[]
}

export type ImportOptions = {
  seriesRenames?: Record<string, string>
  audioOverrides?: Record<number, string | null>
  serviceOverrides?: Record<number, Service>
  skipLegacyIds?: Iterable<number>
}

/** 0 for Sunday to 6 for Saturday */
const weekday = (day: string) => new Date(`${day}T12:00:00Z`).getUTCDay()
const nextDay = (day: string) =>
  new Date(Date.parse(`${day}T12:00:00Z`) + 86_400_000).toISOString().slice(0, 10)

/** Maps the whole export. findAudio looks up an old audio record by its id. */
export function planImport(
  data: CmsExport,
  findAudio: (audioId: string) => CmsAudio | undefined,
  options: ImportOptions = {},
): ImportPlan {
  const {
    seriesRenames = SERIES_RENAMES,
    audioOverrides = AUDIO_OVERRIDES,
    serviceOverrides = SERVICE_OVERRIDES,
    skipLegacyIds = SKIP_LEGACY_IDS,
  } = options
  const skip = new Set(skipLegacyIds)
  const warnings: ImportWarning[] = []
  // Nothing to settle about a sermon that's left out
  const warn = (legacyId: number, kind: WarningKind, message: string) => {
    if (!skip.has(legacyId)) warnings.push({ kind, legacyId, message })
  }
  const status = new Map((data.list ?? []).map((row) => [row.id, row.status]))
  const { seriesFor, merges } = mergeSeries(
    Object.values(data.details).map((d) => d.series),
    seriesRenames,
  )

  // Each sermon as the old CMS has it. Its ids are whole numbers, so this goes in id order.
  type Row = Omit<PlannedSermon, 'date' | 'service'>
  const rows: Row[] = []
  // Sermons whose recording AUDIO_OVERRIDES sets
  const forced = new Set<number>()
  // The recording the old site gives each sermon, whatever AUDIO_OVERRIDES says
  const oldSiteAudio = new Map<number, string>()
  for (const [id, cms] of Object.entries(data.details)) {
    const legacyId = Number(id)
    const title = cleanText(cms.title) || `Sermon of ${cms.date}`

    let audio: string | undefined
    const audioId = cleanText(cms.audioId)
    if (legacyId in audioOverrides) {
      forced.add(legacyId)
      const override = audioOverrides[legacyId]
      const found = override === null ? undefined : checkAudioRecord({ fileName: override })
      if (found && 'fileName' in found) audio = found.fileName
      else if (found) warn(legacyId, found.kind, `AUDIO_OVERRIDES: ${found.message}`)
      // Only to see who else shares it, so a record the override makes unreadable doesn't matter
      try {
        const record = audioId ? checkAudioRecord(findAudio(audioId)) : undefined
        if (record && 'fileName' in record) oldSiteAudio.set(legacyId, record.fileName)
      } catch {
        // Nothing to share
      }
    } else if (!audioId) {
      warn(legacyId, 'no-audio', 'no recording')
    } else {
      const found = checkAudioRecord(findAudio(audioId))
      if ('fileName' in found) audio = found.fileName
      else warn(legacyId, found.kind, `${found.message} (audio ${audioId}); imported without audio`)
    }

    const { passages, problems, placeholder } = mapPassages(cms.passages)
    for (const problem of problems) warn(legacyId, 'passage', problem)
    if (placeholder) {
      warn(legacyId, 'placeholder-passage', 'dropped a bare "Genesis", the old default')
    }
    // Only what the old site showed goes straight onto the new one
    const published = status.get(id) === 'Published'
    if (!published) {
      warn(
        legacyId,
        'not-published',
        status.has(id)
          ? `the old site lists it as "${status.get(id) ?? 'no status'}"; imported as a draft`
          : "it isn't in the old site's list; imported as a draft",
      )
    }

    rows.push({
      legacyId,
      title,
      day: cms.date,
      published,
      speaker: cleanText(cms.speaker) || undefined,
      series: seriesFor.get(cleanText(cms.series)),
      passages,
      description: cleanText(cms.description) || undefined,
      outlineHtml: cms.content?.trim() || undefined,
      audio,
    })
  }

  // The old site sometimes gave a later sermon an earlier recording. One that two sermons share
  // belongs to the one preached on the date in its name, or the ones AUDIO_OVERRIDES gives it.
  // Sermons left out still count here, and so do the ones the old site gives it that
  // AUDIO_OVERRIDES takes it off, so neither deleting the sermon a recording belongs to nor
  // taking the recording off it hands it to a sermon from another day.
  const sharing = new Map<string, Row[]>()
  const share = (fileName: string | undefined, row: Row) => {
    const users = (fileName && sharing.get(fileName)) || []
    if (fileName && !users.includes(row)) sharing.set(fileName, [...users, row])
  }
  for (const row of rows) {
    share(row.audio, row)
    share(oldSiteAudio.get(row.legacyId), row)
  }
  for (const [fileName, users] of sharing) {
    const recorded = recordingDate(fileName)
    if (users.length < 2 || !recorded) continue
    const owners = users.filter(
      (row) => row.day === recorded || (forced.has(row.legacyId) && row.audio === fileName),
    )
    // None preached that day leaves nothing to go by, so they keep sharing it
    if (!owners.length) continue
    const owner = ({ legacyId, audio }: Row) =>
      skip.has(legacyId)
        ? `${legacyId} (in SKIP_LEGACY_IDS)`
        : audio === fileName
          ? String(legacyId)
          : `${legacyId} (given ${audio ?? 'no recording'} by AUDIO_OVERRIDES)`
    for (const row of users) {
      if (owners.includes(row) || row.audio !== fileName) continue
      row.audio = undefined
      warn(
        row.legacyId,
        'audio-date-mismatch',
        `${fileName} is dated ${recorded}; imported without audio, which stays with sermon ` +
          owners.map(owner).join(', '),
      )
    }
  }

  // From here on, only the sermons to import
  const skipped = rows.filter((row) => skip.has(row.legacyId)).map((row) => row.legacyId)
  const kept = rows.filter((row) => !skip.has(row.legacyId))

  // The service, from SERVICE_OVERRIDES, the recording's name or the title, or else guessed
  const services = new Map<number, Service>()
  const unknown: Row[] = []
  for (const row of kept) {
    // A sermon AUDIO_OVERRIDES takes its own recording off keeps the service its name gives, so
    // settling a warning that way doesn't change the sermon's time
    const own = oldSiteAudio.get(row.legacyId)
    const named =
      row.audio ?? (own && (recordingDate(own) ?? row.day) === row.day ? own : undefined)
    const service = serviceOverrides[row.legacyId] ?? serviceFor(named, row.title)
    if (service) services.set(row.legacyId, service)
    else unknown.push(row)
  }
  const hasMorning = new Set(
    kept.filter((row) => services.get(row.legacyId) === 'morning').map((row) => row.day),
  )
  for (const row of unknown) {
    let service: Service = 'morning'
    // Weekday services (Wednesday teaching, Good Friday) are neither Sunday service
    if (weekday(row.day) !== 0) service = 'other'
    else if (hasMorning.has(row.day)) service = 'evening'
    else hasMorning.add(row.day)
    services.set(row.legacyId, service)
    warn(
      row.legacyId,
      'service-guessed',
      `guessed ${service}: neither the recording's name nor the title says which service`,
    )
  }

  const sermons: PlannedSermon[] = kept.map((row) => {
    const service = services.get(row.legacyId)!
    let day = row.day
    // The old site dated some Sunday School classes the Saturday before
    if (service === 'sunday-school' && weekday(day) === 6) {
      day = nextDay(day)
      warn(
        row.legacyId,
        'moved-to-sunday',
        `the old site dates it ${row.day}, a Saturday; dated the Sunday after, ${day}`,
      )
    }
    if (weekday(day) !== 0) {
      warn(row.legacyId, 'not-sunday', `${day} isn't a Sunday: check the service`)
    }
    return { ...row, day, date: '', service }
  })

  // Two sermons at one service is usually one sermon entered twice
  const slots = new Map<string, number[]>()
  for (const s of sermons) {
    const slot = `${s.day} ${s.service}`
    slots.set(slot, [...(slots.get(slot) ?? []), s.legacyId])
  }
  for (const [slot, ids] of slots) {
    if (ids.length < 2) continue
    const [day, service] = slot.split(' ')
    for (const legacyId of ids) {
      warn(legacyId, 'same-service', `${ids.length} sermons on ${day} at the ${service} service`)
    }
  }

  const dates = sermonDates(sermons)
  for (const s of sermons) s.date = dates.get(s.legacyId)!
  sermons.sort((a, b) => a.date.localeCompare(b.date) || a.legacyId - b.legacyId)

  const audio: ImportPlan['audio'] = new Map()
  for (const s of sermons) {
    if (!s.audio) continue
    const entry = audio.get(s.audio)
    if (entry) entry.legacyIds.push(s.legacyId)
    else
      audio.set(s.audio, {
        fileName: s.audio,
        mimeType: audioMimeType(s.audio),
        legacyIds: [s.legacyId],
      })
  }
  for (const { fileName, legacyIds } of audio.values()) {
    if (legacyIds.length < 2) continue
    for (const legacyId of legacyIds) {
      const others = legacyIds.filter((other) => other !== legacyId).join(', ')
      warn(legacyId, 'shared-audio', `${fileName} is also the recording of sermon ${others}`)
    }
  }

  return { sermons, audio, seriesMerges: merges, skipped, warnings }
}

/** Ids as short ranges, e.g. "15, 22-24, 37" */
export function idRanges(ids: Iterable<number>): string {
  const sorted = [...new Set(ids)].sort((a, b) => a - b)
  const parts: string[] = []
  for (let i = 0; i < sorted.length; i++) {
    const start = sorted[i]
    while (sorted[i + 1] === sorted[i] + 1) i++
    parts.push(sorted[i] === start ? String(start) : `${start}-${sorted[i]}`)
  }
  return parts.join(', ')
}

type JSDOMClass = new (html: string) => { window: { document: Document } }

function textOf(node: unknown): string {
  if (!node || typeof node !== 'object') return ''
  const { text, children } = node as { text?: unknown; children?: unknown }
  return (
    (typeof text === 'string' ? text : '') +
    (Array.isArray(children) ? children.map(textOf).join('') : '')
  )
}

/**
 * An old outline's HTML as the outline field's rich text, built with the field's own editor
 * config so only nodes it supports come out. Null when the outline has no text. Throws if the
 * HTML can't be converted.
 */
export function outlineToLexical(
  html: string | undefined,
  editorConfig: SanitizedServerEditorConfig,
  JSDOM: JSDOMClass,
): NonNullable<Sermon['outline']> | null {
  if (!html?.trim()) return null
  const state = convertHTMLToLexical({ editorConfig, html, JSDOM })
  if (!textOf(state.root).replace(/\s/g, '')) return null
  return state as unknown as NonNullable<Sermon['outline']>
}

/**
 * What the import writes to a sermon. Not its status: a new sermon gets the old site's, and an
 * existing one keeps whatever editors gave it.
 */
export type SermonData = {
  title: string
  date: string
  service: Service
  speaker: Sermon['speaker']
  series: Sermon['series']
  passages: Passage[]
  audio: Sermon['audio']
  description: string | null
  outline: Sermon['outline']
  legacyId: number
}

const asInput = (d: SermonData) => ({
  ...d,
  passages: d.passages as NonNullable<Sermon['passages']>,
})

/**
 * What the import creates a sermon with: the old site's status, and the planned slug.
 * generateSlug: false keeps the slug field from making its own from the date and title.
 */
export const newSermon = (d: SermonData, slug: string, published: boolean) => ({
  ...asInput(d),
  slug,
  generateSlug: false,
  _status: published ? ('published' as const) : ('draft' as const),
})

/** The fields of a saved sermon that sermonUpdate sends back */
export type SavedSermon = Pick<
  Sermon,
  | 'title'
  | 'date'
  | 'service'
  | 'speaker'
  | 'series'
  | 'passages'
  | 'audio'
  | 'description'
  | 'outline'
  | 'legacyId'
  | 'slug'
  | '_status'
>

/**
 * What the import saves an existing sermon with: its own values, with the import's on top when
 * given. Payload starts an update from the latest version, which a failed save can leave behind
 * the sermon and an editor's unpublished draft is ahead of, so all of them go, the status
 * included: the import never publishes or unpublishes a sermon. The slug stays as it is.
 */
export const sermonUpdate = (existing: SavedSermon, d?: SermonData) => ({
  title: existing.title,
  date: existing.date,
  service: existing.service,
  speaker: existing.speaker,
  series: existing.series,
  passages: existing.passages,
  audio: existing.audio,
  description: existing.description,
  outline: existing.outline,
  legacyId: existing.legacyId,
  slug: existing.slug,
  ...(d && asInput(d)),
  _status: existing._status,
  generateSlug: false,
})

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value ? String(value.id) : String(value ?? '')

/** JSON with sorted keys, so stored rich text compares equal whatever order it comes back in */
function stableJSON(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(stableJSON).join(',')}]`
  if (value && typeof value === 'object') {
    const entries = Object.entries(value).filter(([, v]) => v !== undefined)
    entries.sort(([a], [b]) => a.localeCompare(b))
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJSON(v)}`).join(',')}}`
  }
  return JSON.stringify(value ?? null)
}

const passageKey = (list?: Passage[] | null) =>
  JSON.stringify(
    (list ?? []).map((p) => [
      p.book,
      p.startChapter ?? null,
      p.startVerse ?? null,
      p.endChapter ?? null,
      p.endVerse ?? null,
    ]),
  )

/** A sermon's fields as a main document, a version or the import has them */
type Comparable = {
  title?: string | null
  date?: string | null
  service?: string | null
  speaker?: unknown
  series?: unknown
  passages?: Passage[] | null
  audio?: unknown
  description?: string | null
  outline?: unknown
  legacyId?: number | null
  slug?: string | null
}

/** Whether two sermons agree on a field, however the database returns it */
const SAME: Record<keyof Comparable, (a: Comparable, b: Comparable) => boolean> = {
  title: (a, b) => (a.title ?? null) === (b.title ?? null),
  date: (a, b) => !!a.date && !!b.date && new Date(a.date).getTime() === new Date(b.date).getTime(),
  service: (a, b) => (a.service ?? null) === (b.service ?? null),
  speaker: (a, b) => idOf(a.speaker) === idOf(b.speaker),
  series: (a, b) => idOf(a.series) === idOf(b.series),
  passages: (a, b) => passageKey(a.passages) === passageKey(b.passages),
  audio: (a, b) => idOf(a.audio) === idOf(b.audio),
  description: (a, b) => (a.description || null) === (b.description || null),
  outline: (a, b) => stableJSON(a.outline ?? null) === stableJSON(b.outline ?? null),
  legacyId: (a, b) => (a.legacyId ?? null) === (b.legacyId ?? null),
  slug: (a, b) => (a.slug ?? null) === (b.slug ?? null),
}

const IMPORTED_FIELDS = [
  'title',
  'date',
  'service',
  'speaker',
  'series',
  'passages',
  'audio',
  'description',
  'outline',
  'legacyId',
] as const satisfies (keyof SermonData)[]

/** The fields where a saved sermon differs from what the import would write */
export function changedFields(existing: Comparable, data: SermonData): string[] {
  return IMPORTED_FIELDS.filter((field) => !SAME[field](existing, data))
}

/**
 * What a sermon's latest version has to agree with its main document on: the fields the import
 * writes, and the slug it creates it with. The outline is left out, so reading every sermon's
 * latest version stays cheap.
 */
const VERSION_FIELDS = [
  'title',
  'date',
  'service',
  'speaker',
  'series',
  'passages',
  'description',
  'audio',
  'slug',
  'legacyId',
] as const satisfies (keyof Comparable)[]

/** What the import reads of each sermon's latest version (find with draft: true) */
export const VERSION_SELECT = {
  title: true,
  date: true,
  service: true,
  speaker: true,
  series: true,
  passages: true,
  description: true,
  audio: true,
  slug: true,
  legacyId: true,
  _status: true,
} as const satisfies Record<(typeof VERSION_FIELDS)[number] | '_status', true>

type Status = { _status?: 'draft' | 'published' | null }

/** A sermon's latest version as the import reads it */
export type LatestVersion = Comparable & Status

/**
 * Whether a sermon needs saving again to put its latest version right. A save that fails
 * partway (as on Cosmos DB, which had no transactions) can write the sermon and then fail on its version, which leaves it out
 * of the admin's list or shows old values there: then there's no latest version, or a published
 * one that disagrees with the sermon on the fields the import owns.
 *
 * Decided by content, not timestamps: renaming a speaker or series rewrites their sermons' search
 * text directly, which moves updatedAt without a version, and saving those sermons again would
 * add a version to each and drop editors' drafts. A latest version that's a draft is an editor's
 * unpublished work, so it's never behind.
 */
export function versionIsBehind(doc: Comparable & Status, latest?: LatestVersion): boolean {
  if (!latest) return true
  if (latest._status === 'draft') return false
  return VERSION_FIELDS.some((field) => !SAME[field](doc, latest))
}

/**
 * Whether a sermon's latest version is an editor's unpublished work: a draft of a published
 * sermon, or a draft that has moved on from an unpublished sermon's main document.
 */
export const hasEditorDraft = (doc: Comparable & Status, latest?: LatestVersion) =>
  latest?._status === 'draft' &&
  (doc._status === 'published' || VERSION_FIELDS.some((field) => !SAME[field](doc, latest)))

/** Whether a sermon has no recording, in its main document or its latest version */
export const audioMissing = (doc: Comparable, latest?: LatestVersion) =>
  idOf(doc.audio) === '' && idOf(latest?.audio) === ''

/** One of a sermon's versions as findVersions returns it */
export type SermonVersion = { version: Comparable & Status; createdAt?: string; updatedAt?: string }

/** What a sermon's versions say about its recording */
export type AudioHistory =
  /** None of them has had one: the import created it without, and nobody has given it one */
  | { kind: 'never' }
  /** Some had one, so it was taken off the sermon since: the ids of the recordings they had */
  | { kind: 'removed'; audio: string[] }
  /** They can't say. unsaved: there are none, e.g. a save that failed partway */
  | { kind: 'unknown'; reason: string; unsaved?: true }

/**
 * Whether a database keeps a deleted document's id in the documents and versions that point to
 * it, by its Payload adapter's name. MongoDB (mongoose), which the site ran on until 2026-11-03,
 * does. SQLite and Postgres don't: their foreign keys set it to null, in every version too.
 */
export const keepsDeletedIds = (adapterName: string) => adapterName === 'mongoose'

/**
 * Whether a sermon has ever had a recording, from all of its versions: the one the import created
 * it with and one for each save since. Only a sermon none of them has had one is missing its
 * recording because the import created it without (its copy failed, or the old site's audio
 * record was missing), so only that one gets it linked. Any other was given one and had it taken
 * off, however it was given, so the import never undoes an editor's removal.
 *
 * Decided by content, with no timestamps: all of them have to be looked at, not just the one the
 * sermon was created with, and what matters is only that it's among them. Payload keeps a
 * sermon's last maxPerDoc versions, deleting the oldest when a save adds one more, so with fewer
 * than that none has been deleted; with that many the first may be gone, and the history is
 * unknown.
 *
 * That relies on the versions keeping the id of a recording someone deleted under Sermon audio,
 * as MongoDB does (keepsDeletedIds). SQLite (local development and the tests) clears it from every
 * sermon and version, so there a removal followed by deleting the recording leaves no trace, and
 * the history is unknown for any sermon changed since it was created: only one with just the
 * version the import created it with, never rewritten, is 'never'. Payload writes a new version's
 * createdAt and updatedAt together, and moves only updatedAt when it rewrites one in place, as
 * unpublishing does. That leaves one case SQLite gets wrong: a recording deleted under Sermon audio
 * while a sermon nobody had changed since the import still had it reads as 'never', so the next
 * run gives it back (copying it into storage again). The admin turns that delete away, so it
 * happens only outside it, e.g. straight from the database.
 */
export function audioHistory(
  versions: SermonVersion[],
  maxPerDoc: number,
  options: { keepsDeletedIds: boolean },
): AudioHistory {
  const had = [...new Set(versions.map((v) => idOf(v.version.audio)).filter(Boolean))]
  if (had.length) return { kind: 'removed', audio: had }
  if (!versions.length) {
    return { kind: 'unknown', reason: 'it has no saved version yet', unsaved: true }
  }
  if (versions.length >= maxPerDoc) {
    return {
      kind: 'unknown',
      reason: `it has ${versions.length} versions, the most Payload keeps, so the first may be gone`,
    }
  }
  const rewritten = versions.some((v) => v.updatedAt !== v.createdAt)
  if (!options.keepsDeletedIds && (versions.length > 1 || rewritten)) {
    return {
      kind: 'unknown',
      reason:
        'it has been changed since the import created it, and this database clears a recording ' +
        "deleted under Sermon audio from every version, so they can't show one was taken off",
    }
  }
  return { kind: 'never' }
}

/**
 * What a run does about the recording planned for a sermon:
 * - create: the sermon is new, and is created with it
 * - keep: the sermon (or an editor's draft of it) has it already
 * - link: the sermon is missing it and none of its versions has had one, so it gets it now.
 *   --overwrite links it to every sermon missing it.
 * - other: the sermon has another recording, or one whose document has been deleted
 * - removed: the sermon is missing it because someone took it off: the import leaves it off
 * - unknown: the sermon is missing it, and its versions can't say why (see audioHistory)
 * - editor-draft: the sermon is missing it, and an editor has an unpublished draft of it, which
 *   linking would publish or lose (see existingSermonWrite)
 * A recording is copied and given a document only when one of its sermons creates, keeps or links
 * it (recordingsInUse).
 */
export type AudioUse = 'create' | 'keep' | 'link' | 'other' | 'removed' | 'unknown' | 'editor-draft'

export function audioUse(
  existing: (Comparable & Status) | undefined,
  latest: LatestVersion | undefined,
  options: {
    /** The planned recording's document, when it has one */
    docId?: unknown
    /** audioHistory of the sermon's versions, read when audioMissing */
    history?: AudioHistory
    overwrite?: boolean
  } = {},
): AudioUse {
  if (!existing) return 'create'
  const { docId, history, overwrite = false } = options
  const planned = idOf(docId)
  if (planned && [existing.audio, latest?.audio].some((audio) => idOf(audio) === planned)) {
    return 'keep'
  }
  if (overwrite) return 'link'
  if (!audioMissing(existing, latest)) return 'other'
  if (history?.kind === 'removed') return 'removed'
  if (history?.kind !== 'never') return 'unknown'
  if (hasEditorDraft(existing, latest)) return 'editor-draft'
  return 'link'
}

/** The uses of a planned recording that need it in storage and in the sermon-audio collection */
const USES_RECORDING: AudioUse[] = ['create', 'keep', 'link']

/**
 * The recordings a run copies and makes documents for: those one of the run's sermons creates,
 * keeps or links (audioUse, by legacy id). The rest are left out: every sermon planned to use them
 * exists without them, e.g. an editor took one off and deleted it under Sermon audio, and copying
 * it would put it back in public storage. Sermons that SKIP_LEGACY_IDS leaves out or AUDIO_OVERRIDES
 * gives no recording aren't planned to use one.
 */
export function recordingsInUse<R extends { legacyIds: number[] }>(
  recordings: R[],
  uses: Map<number, AudioUse>,
): { used: R[]; unused: R[] } {
  const isUsed = (r: R) =>
    r.legacyIds.some((id) => {
      const use = uses.get(id)
      return use !== undefined && USES_RECORDING.includes(use)
    })
  return { used: recordings.filter(isUsed), unused: recordings.filter((r) => !isUsed(r)) }
}

/**
 * The warning about a sermon a run leaves without its planned recording, if it needs one: an
 * editor took a recording off it (audio-removed), the import can't tell (audio-not-linked), or an
 * editor's draft is in the way. docIds has the documents of the recordings, by file name, as they
 * are at the end of the run, used by it or not: whether one exists decides between linking it in
 * the admin and uploading it again. versionSaved: the run gave the sermon the version it was
 * missing, which the next run reads.
 */
export function audioWarning(
  sermon: { legacyId: number; audio?: string },
  use: AudioUse | undefined,
  history: AudioHistory | undefined,
  docIds: Map<string, unknown>,
  versionSaved = false,
): ImportWarning | undefined {
  const { legacyId, audio } = sermon
  if (!audio) return undefined
  const settle = `set AUDIO_OVERRIDES[${legacyId}] = null in src/sermons/importMapping.ts to settle it`
  const linkOrUpload = docIds.has(audio) ? 'Link' : 'Upload'
  if (use === 'unknown' && history?.kind === 'unknown' && history.unsaved && versionSaved) {
    const message =
      `${audio} wasn't linked yet: the sermon had no saved version, so the import couldn't tell ` +
      'whether a recording was taken off it. This run saved one, so the next run links it. To ' +
      `leave it off, set AUDIO_OVERRIDES[${legacyId}] = null in src/sermons/importMapping.ts.`
    return { kind: 'audio-not-linked', legacyId, message }
  }
  if (use === 'removed') {
    const names = new Map([...docIds].map(([name, id]) => [idOf(id), name]))
    const had = history?.kind === 'removed' ? history.audio : []
    if (had.some((id) => names.get(id) === audio)) {
      const message = `${audio} was taken off the sermon after the import, which leaves it off; ${settle}`
      return { kind: 'audio-removed', legacyId, message }
    }
    // The plan has another recording than the one taken off, e.g. from AUDIO_OVERRIDES
    const taken = new Set(
      had.map((id) => names.get(id) ?? 'a recording since deleted under Sermon audio'),
    )
    const message =
      `${[...taken].join(' and ') || 'Its recording'} was taken off the sermon after the import, ` +
      `so the import leaves ${audio} off it too. ${linkOrUpload} ${audio} in the admin if the ` +
      `sermon should have it, or ${settle}.`
    return { kind: 'audio-removed', legacyId, message }
  }
  if (use === 'unknown') {
    const reason = history?.kind === 'unknown' ? history.reason : "its versions weren't read"
    const message =
      `${audio} wasn't linked: the import can't tell whether a recording was taken off the ` +
      `sermon (${reason}). ${linkOrUpload} it in the admin if the sermon should have it, or ` +
      `${settle}.`
    return { kind: 'audio-not-linked', legacyId, message }
  }
  if (use === 'editor-draft') {
    const message =
      `${audio} wasn't linked: an editor has an unpublished draft of the sermon, which the ` +
      `import leaves alone. ${docIds.has(audio) ? 'Link the recording in the admin, or publish' : 'Publish'} ` +
      'the draft and run the import again to link it.'
    return { kind: 'audio-not-linked', legacyId, message }
  }
  return undefined
}

export type SermonWrite =
  /** Leave it as it is */
  | { action: 'none' }
  /**
   * Save it whole, from its main document with the old site's values on top for --overwrite.
   * linksAudio: it gets a recording it was missing.
   */
  | {
      action: 'save'
      data: ReturnType<typeof sermonUpdate>
      changed: string[]
      linksAudio: boolean
    }
  /** Link the recording it's missing, and send nothing else */
  | { action: 'link-audio'; data: { audio: NonNullable<Sermon['audio']> } }

/**
 * What the import writes to a sermon it imported before. By default it leaves editors' work
 * alone and only puts a version right (versionIsBehind) or links the recording a sermon is
 * missing because the import created it without: one whose copy failed on an earlier run. That
 * needs the recording planned for it (AUDIO_OVERRIDES included) to have a document now, an empty
 * audio field in both the sermon and its latest version, and no version that has had one
 * (audioHistory): a recording someone took off stays off. --overwrite puts the old site's values
 * back, recordings included.
 *
 * Linking sends only { audio }; Payload fills in the rest from the latest version. When that's an
 * editor's draft, though, an update would make the draft the sermon and unpublish it, and one with
 * draft: true would add the recording to the draft only, which the editor's open form can save
 * over and the site doesn't show until it's published. So a sermon with an editor's draft is left
 * alone (audioUse says editor-draft, and the import warns).
 */
export function existingSermonWrite(
  existing: SavedSermon,
  latest: LatestVersion | undefined,
  d: SermonData,
  overwrite = false,
  history?: AudioHistory,
): SermonWrite {
  const changed = overwrite ? changedFields(existing, d) : []
  const linkAudio =
    !overwrite &&
    d.audio != null &&
    audioUse(existing, latest, { docId: d.audio, history }) === 'link'
  if (changed.length || versionIsBehind(existing, latest)) {
    // Behind means no latest version or a published one, so there's no editor's draft to keep
    // (--overwrite replaces one on purpose)
    const base = linkAudio ? { ...existing, audio: d.audio } : existing
    const data = sermonUpdate(base, changed.length ? d : undefined)
    const linksAudio = idOf(existing.audio) === '' && idOf(data.audio) !== ''
    return { action: 'save', data, changed, linksAudio }
  }
  if (!linkAudio) return { action: 'none' }
  return { action: 'link-audio', data: { audio: d.audio! } }
}

/**
 * Cosmos DB errors to wait out and retry, however they're wrapped: "request rate is large" (code
 * 16500, HTTP 429) and ExceededTimeLimit (code 50), which it returns when it's busy too.
 */
export function isThrottled(err: unknown): boolean {
  let e: unknown = err
  for (let depth = 0; e && typeof e === 'object' && depth < 5; depth++) {
    const { code, codeName, status, statusCode, message, cause } = e as Record<string, unknown>
    if (code === 16500 || code === 50 || codeName === 'ExceededTimeLimit') return true
    if (status === 429 || statusCode === 429) return true
    if (
      /\b16500\b|request rate is large|toomanyrequests|exceededtimelimit/i.test(
        String(message ?? ''),
      )
    ) {
      return true
    }
    e = cause
  }
  return false
}

/** Text to print without its secrets: SAS signatures, storage account keys, URL passwords */
export const redact = (text: string) =>
  text
    .replace(/([?&]sig=)[^&\s'"]+/gi, '$1REDACTED')
    .replace(/((?:AccountKey|SharedAccessSignature)=)[^;\s'"]+/gi, '$1REDACTED')
    .replace(/(\/\/)[^\s/@:]+:[^\s/@]+@/g, '$1REDACTED@')

/**
 * The sermon-audio documents to link and the ones to create or complete. A recording whose copy
 * failed still links to the document it has, so a re-run doesn't take it off sermons imported
 * before; it only gets no new or changed document.
 */
export function planAudioDocs<R extends { fileName: string }, Id>(
  recordings: R[],
  docs: Map<string, { id: Id; filesize?: number | null; duration?: number | null }>,
  copyFailed: Set<string>,
): { ids: Map<string, Id>; todo: R[] } {
  const ids = new Map<string, Id>()
  const todo: R[] = []
  for (const r of recordings) {
    const doc = docs.get(r.fileName)
    if (doc) ids.set(r.fileName, doc.id)
    if (!copyFailed.has(r.fileName) && (!doc?.duration || !doc.filesize)) todo.push(r)
  }
  return { ids, todo }
}

/**
 * More than half the copies failing means storage itself is the problem, e.g. a connection string
 * that no longer works, so the import stops before writing anything
 */
export const tooManyCopiesFailed = ({ attempted, failed }: { attempted: number; failed: number }) =>
  failed > attempted / 2
