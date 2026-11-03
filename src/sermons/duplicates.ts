import type { PayloadRequest, Where } from 'payload'

import type { Sermon, SermonAudio } from '@/payload-types'
import { passageRange, type Passage } from './bible'
import { addDays, fromLocal, localDate, TIME_ZONE } from './services'

// Spotting sermons entered twice. The old site had some: two entries sharing one recording, one
// sermon uploaded as two files, one re-entered on the Wednesday after. The sermon editor warns
// about look-alikes, and the collection's hooks turn away the clear cases (preventDuplicates.ts).

/** Services that have one sermon a day; Sunday School and Other may have several */
export const ONE_SERMON_SERVICES: readonly string[] = ['morning', 'evening']

/** How many days apart two sermons can be for the editor to call them possible duplicates */
export const DUPLICATE_WINDOW_DAYS = 14

/**
 * How close two recordings' lengths (seconds) and sizes (a share of the larger) are when one may
 * be the other uploaded again: the old site's 536 and 540 were 45:55 and 46:04, 32.6 and 32.7 MB.
 */
export const SAME_LENGTH_SECONDS = 15
export const SAME_SIZE_SHARE = 0.03

/**
 * How recently the other recording was uploaded. Recordings made the same way share a bitrate (536
 * and 540 have the same bytes per second), so sermons of about the same length are about the same
 * size too: of the 195 recordings from October 2024 to October 2026, 23% have another that close in
 * the 30 days before, and 5% in the 7 days before, mostly the same Sunday's other service. A file
 * uploaded twice goes up within days of the first.
 */
export const UPLOAD_WINDOW_DAYS = 7

const DAY_MS = 24 * 60 * 60 * 1000

type ID = number | string
type Related = ID | { id: ID } | null | undefined

export const idOf = (value: Related): ID | undefined =>
  value && typeof value === 'object' ? value.id : (value ?? undefined)

/** Whether two relationship values point at the same document; ids may be numbers or strings */
export function sameId(a: Related, b: Related): boolean {
  const [x, y] = [idOf(a), idOf(b)]
  return x !== undefined && y !== undefined && String(x) === String(y)
}

/** The local day (YYYY-MM-DD) a sermon was preached, or undefined when its date isn't a date */
export function sermonDay(date: Date | string | null | undefined): string | undefined {
  if (!date) return undefined
  const time = new Date(date).getTime()
  return Number.isNaN(time) ? undefined : localDate(new Date(time))
}

/** A date query from the start of one local day to the end of another */
export const localDays = (first: string, last: string) => ({
  greater_than_equal: fromLocal(first, '00:00').toISOString(),
  less_than: fromLocal(addDays(last, 1), '00:00').toISOString(),
})

const fullDate = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: TIME_ZONE })

/** “Grace” (Sunday, January 7, 2024): a sermon as an error message names it */
export const describeSermon = ({ title, date }: Pick<Sermon, 'title' | 'date'>) =>
  `“${title}” (${fullDate.format(new Date(date))})`

const NUMBER = String.raw`(?:\d+|[ivx]+|one|two|three|four|five|six|seven|eight|nine|ten)`
const PART = new RegExp(String.raw`\b(?:part|pt)\.?\s*${NUMBER}\b`, 'g')

/**
 * A title as it's compared: lowercase, without accents, punctuation or the words that mark a
 * sermon carried on from an earlier one ("cont.", "continued", "part 2").
 */
export function comparableTitle(title: string): string {
  return title
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/['‘’]/g, '')
    .replace(PART, ' ')
    .replace(/\b(?:continued|contd|cont)\b/g, ' ')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
}

export function similarTitles(a: string, b: string): boolean {
  const title = comparableTitle(a)
  return title !== '' && title === comparableTitle(b)
}

// A sermon's passages as the verses they cover, in order, with ranges that touch joined up, so
// "John 3:1-8; 3:9-21" covers the same verses as "John 3:1-21"
function verseRanges(passages: Passage[] | null | undefined) {
  const ranges = (passages ?? [])
    .flatMap((p) => passageRange(p) ?? [])
    .sort((x, y) => x.start - y.start)
  const joined: { start: number; end: number }[] = []
  for (const range of ranges) {
    const last = joined.at(-1)
    if (last && range.start <= last.end + 1) last.end = Math.max(last.end, range.end)
    else joined.push({ ...range })
  }
  return joined
}

/**
 * How two sermons' passages compare: the same verses, some verses in common, or none. A whole
 * chapter or book covers all of its own.
 */
export function passageMatch(
  a: Passage[] | null | undefined,
  b: Passage[] | null | undefined,
): 'same' | 'overlap' | undefined {
  const mine = verseRanges(a)
  const others = verseRanges(b)
  if (!mine.some((x) => others.some((y) => x.start <= y.end && y.start <= x.end))) return undefined
  const same =
    mine.length === others.length &&
    mine.every((x, i) => x.start === others[i].start && x.end === others[i].end)
  return same ? 'same' : 'overlap'
}

/** Whether two sermons' passages share a verse */
export const passagesOverlap = (
  a: Passage[] | null | undefined,
  b: Passage[] | null | undefined,
): boolean => passageMatch(a, b) !== undefined

export type DuplicateReason =
  'title' | 'same-passage' | 'overlapping-passage' | 'recording' | 'similar-recording'

export type PossibleDuplicate = {
  id: ID
  title: string
  date: string
  service?: string | null
  published: boolean
  reasons: DuplicateReason[]
}

/** What the sermon editor has entered so far; the id once it's saved */
export type SermonDraft = {
  id?: ID
  title?: string | null
  date?: string | null
  passages?: Passage[] | null
  audio?: Related
}

/**
 * Other sermons that may be this one entered twice: within DUPLICATE_WINDOW_DAYS with a similar
 * title or a shared passage, any with the same recording, and any within DUPLICATE_WINDOW_DAYS
 * whose recording looks like this one's uploaded again. Each sermon as its editor would see it, so
 * drafts as last saved. At most four bounded queries, on the indexed date, audio,
 * possibleDuplicateOf and id fields.
 */
export async function findPossibleDuplicates(
  req: PayloadRequest,
  sermon: SermonDraft,
): Promise<PossibleDuplicate[]> {
  const found = new Map<string, PossibleDuplicate>()
  const add = (
    doc: Pick<Sermon, 'id' | 'title' | 'date' | 'service' | '_status'>,
    reason: DuplicateReason,
  ) => {
    const entry = found.get(String(doc.id)) ?? {
      id: doc.id,
      title: doc.title,
      date: doc.date,
      service: doc.service,
      published: doc._status === 'published',
      reasons: [],
    }
    if (!entry.reasons.includes(reason)) entry.reasons.push(reason)
    found.set(String(doc.id), entry)
  }
  const others: Where[] = sermon.id !== undefined ? [{ id: { not_equals: sermon.id } }] : []
  const select = { title: true, date: true, service: true, _status: true } as const
  const query = { depth: 0, pagination: false, overrideAccess: true, req } as const

  const day = sermonDay(sermon.date)
  const window = day
    ? localDays(addDays(day, -DUPLICATE_WINDOW_DAYS), addDays(day, DUPLICATE_WINDOW_DAYS))
    : undefined
  const inWindow = (date: string) =>
    window !== undefined &&
    Date.parse(date) >= Date.parse(window.greater_than_equal) &&
    Date.parse(date) < Date.parse(window.less_than)

  if (window) {
    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { and: [{ date: window }, ...others] },
      select: { ...select, passages: true },
      // Each sermon's latest version: Payload saves a later draft only as a version
      draft: true,
      // Four weeks of sermons is a dozen or two; the limit only bounds a mistake
      limit: 100,
      ...query,
    })
    for (const doc of docs) {
      if (sermon.title && similarTitles(sermon.title, doc.title)) add(doc, 'title')
      const passages = passageMatch(sermon.passages, doc.passages)
      if (passages) add(doc, passages === 'same' ? 'same-passage' : 'overlapping-passage')
    }
  }

  const audio = idOf(sermon.audio)
  if (audio !== undefined) {
    // The recording itself says which one it may duplicate; others may say they duplicate it.
    // An editor who found they're different sermons ticks notADuplicate on the flagged one.
    const { docs: recordings } = await req.payload.find({
      collection: 'sermon-audio',
      where: { or: [{ id: { equals: audio } }, { possibleDuplicateOf: { equals: audio } }] },
      select: { possibleDuplicateOf: true, notADuplicate: true },
      limit: 20,
      ...query,
    })
    const twins = recordings.flatMap((r) =>
      r.notADuplicate ? [] : sameId(r.id, audio) ? (idOf(r.possibleDuplicateOf) ?? []) : [r.id],
    )
    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { and: [{ audio: { in: [audio, ...twins] } }, ...others] },
      select: { ...select, audio: true },
      draft: true,
      limit: 20,
      ...query,
    })
    for (const doc of docs) {
      if (sameId(doc.audio, audio)) add(doc, 'recording')
      // Different sermons of about the same length are common, so only ones near this one's date
      else if (inWindow(doc.date)) add(doc, 'similar-recording')
    }
  }

  // A published latest version is what the site shows; under a newer draft, the sermon itself may
  // still be published
  const drafts = [...found.values()].filter((d) => !d.published).map((d) => d.id)
  if (drafts.length) {
    const { docs } = await req.payload.find({
      collection: 'sermons',
      where: { and: [{ id: { in: drafts } }, { _status: { equals: 'published' } }] },
      select: { _status: true },
      limit: drafts.length,
      ...query,
    })
    for (const doc of docs) {
      const entry = found.get(String(doc.id))
      if (entry) entry.published = true
    }
  }

  return [...found.values()].sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * Another recording that may be this one uploaded again: uploaded in the last UPLOAD_WINDOW_DAYS,
 * within SAME_LENGTH_SECONDS of its length and SAME_SIZE_SHARE of its size. The closest in length,
 * if there are several. One query, on the indexed duration.
 */
export async function findDuplicateRecording(
  req: PayloadRequest,
  { id, duration, filesize }: Pick<SermonAudio, 'id' | 'duration' | 'filesize'>,
): Promise<SermonAudio['id'] | undefined> {
  if (!duration || !filesize) return undefined
  const { docs } = await req.payload.find({
    collection: 'sermon-audio',
    where: {
      and: [
        {
          duration: {
            greater_than_equal: duration - SAME_LENGTH_SECONDS,
            less_than_equal: duration + SAME_LENGTH_SECONDS,
          },
        },
        // Within the share of the larger of the two sizes, whichever that is
        {
          filesize: {
            greater_than_equal: filesize * (1 - SAME_SIZE_SHARE),
            less_than_equal: filesize / (1 - SAME_SIZE_SHARE),
          },
        },
        {
          createdAt: {
            greater_than_equal: new Date(Date.now() - UPLOAD_WINDOW_DAYS * DAY_MS).toISOString(),
          },
        },
        { id: { not_equals: id } },
      ],
    },
    select: { duration: true },
    depth: 0,
    limit: 10,
    pagination: false,
    overrideAccess: true,
    req,
  })
  const gap = (doc: { duration?: number | null }) => Math.abs((doc.duration ?? 0) - duration)
  return docs.sort((a, b) => gap(a) - gap(b))[0]?.id
}
