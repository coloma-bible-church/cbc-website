import type { Payload, TypedUser, Where } from 'payload'

import type { Sermon, Series, Speaker } from '@/payload-types'
import { MEDIA_TAG, SERMONS_TAG } from '@/utilities/cacheTags'
import { fromLocal, localDate } from '@/utilities/churchTime'
import { draftOptions } from '@/utilities/drafts'
import { payloadClient } from '@/utilities/payloadClient'
import { curlyQuotes } from '@/utilities/typography'
import {
  BOOKS,
  bookByCode,
  bookIndex,
  findBook,
  parseReference,
  passageChapters,
  passageRange,
  type BookCode,
  type Passage,
} from './bible'
import { normalizeSearchText } from './searchText'
import { SERVICES, type Service } from './services'
import { cached } from '@/utilities/cache'

export const SERMONS_PER_PAGE = 20

const MAX_QUERY_LENGTH = 100
// Each word becomes its own pattern match on the search text
const MAX_WORDS = 8

export type SearchParams = Record<string, string | string[] | undefined>

/** A visitor's sermon search, checked and normalized. Nothing in it is passed on unchecked. */
export type SermonQuery = {
  /** The search box as typed (trimmed and shortened), to show back in the form */
  q?: string
  /** Words to look for in sermons' search text */
  text?: string
  /** A Bible reference typed in the search box */
  reference?: Passage
  book?: BookCode
  chapter?: number
  speaker?: string
  series?: string
  service?: Service
  year?: number
  /** Oldest first; without it, newest first */
  sort?: 'oldest'
  page: number
}

const first = (value: string | string[] | undefined) =>
  (Array.isArray(value) ? value[0] : value)?.trim() || undefined

const wholeNumber = (value: string | undefined, min: number, max: number) => {
  if (!value || !/^\d{1,4}$/.test(value)) return undefined
  const n = Number(value)
  return n >= min && n <= max ? n : undefined
}

const slug = (value: string | undefined) =>
  value && /^[\w-]{1,100}$/.test(value) ? value : undefined

/** The search box's words, normalized the same way as the stored search text */
export function searchWords(text: string): string | undefined {
  const words = normalizeSearchText(text)
    .replace(/[^\p{L}\p{N}'-]+/gu, ' ')
    .split(' ')
    .map((word) => word.replace(/^['-]+|['-]+$/g, ''))
    .filter(Boolean)
  return [...new Set(words)].slice(0, MAX_WORDS).join(' ') || undefined
}

// Keeps a typed reference within its book, and drops an end that comes before the start
function cleanReference(reference: Passage): Passage {
  const chapters = bookByCode(reference.book)?.chapters ?? 150
  const cleaned = { ...reference }
  if (cleaned.endChapter != null && cleaned.endChapter > chapters) {
    cleaned.endChapter = chapters
    cleaned.endVerse = undefined
  }
  const range = passageRange(cleaned)
  if (range && range.end < range.start) {
    cleaned.endChapter = undefined
    cleaned.endVerse = undefined
  }
  return cleaned
}

/** Reads the sermon list's search parameters, ignoring anything that isn't valid */
export function parseSermonQuery(params: SearchParams): SermonQuery {
  const query: SermonQuery = { page: wholeNumber(first(params.page), 1, 9999) ?? 1 }

  const q = first(params.q)?.replace(/\s+/g, ' ').slice(0, MAX_QUERY_LENGTH).trim()
  if (q) {
    query.q = q
    const reference = parseReference(q)
    if (reference) query.reference = cleanReference(reference)
    // A book name on its own is often an ordinary word or a name as well ("Mark", "Job", "Acts",
    // "Song"), so it also matches as text
    if (!reference || reference.startChapter == null) query.text = searchWords(q)
  }

  const bookParam = first(params.book)?.slice(0, 30)
  const book = bookParam ? (bookByCode(bookParam) ?? findBook(bookParam)) : undefined
  if (book) {
    query.book = book.code
    query.chapter = wholeNumber(first(params.chapter), 1, book.chapters)
  }

  query.speaker = slug(first(params.speaker))
  query.series = slug(first(params.series))
  query.service = SERVICES.find(({ value }) => value === first(params.service))?.value
  query.year = wholeNumber(first(params.year), 1900, 2100)
  query.sort = first(params.sort) === 'oldest' ? 'oldest' : undefined

  // Leave out what isn't set, so equal searches look (and cache) the same
  for (const key of Object.keys(query) as (keyof SermonQuery)[]) {
    if (query[key] === undefined) delete query[key]
  }
  return query
}

/**
 * Whether something was typed in the search box with neither words nor a Bible passage in it ("%",
 * "?!", an emoji). No sermon matches it: without this, the search would list every sermon.
 */
export const searchesForNothing = (query: Pick<SermonQuery, 'q' | 'text' | 'reference'>) =>
  Boolean(query.q && !query.text && !query.reference)

/**
 * Reads a series', speaker's or service's own list of sermons: just its page and order. The page
 * says which sermons it lists, so any other search in its address is ignored.
 */
export function parseGroupQuery(params: SearchParams): Pick<SermonQuery, 'page' | 'sort'> {
  const { page, sort } = parseSermonQuery(params)
  return sort ? { page, sort } : { page }
}

/**
 * The list's address without the request's empty parameters and page=1, or nothing if it has none.
 * Without JavaScript the search form sends every field, filled in or not.
 */
export function withoutEmptyParams(params: SearchParams, path = '/sermons'): string | undefined {
  const kept = new URLSearchParams()
  let removed = false
  for (const [key, value] of Object.entries(params)) {
    for (const item of [value ?? []].flat()) {
      const empty = !item.trim() || (key === 'page' && item.trim() === '1')
      if (empty) removed = true
      else kept.append(key, item)
    }
  }
  if (!removed) return undefined
  const search = kept.toString()
  return search ? `${path}?${search}` : path
}

/** Whether a search narrows the list, as opposed to just paging through it */
export const isFiltered = (query: SermonQuery) =>
  Boolean(query.q || query.book || query.speaker || query.series || query.service || query.year)

/**
 * The sermon list's address for a search, on the given page. A series', speaker's or service's own
 * list has its own address (`path`), and only its page and order in the search.
 */
export function sermonListPath(
  query: Omit<Partial<SermonQuery>, 'page'>,
  page = 1,
  path = '/sermons',
): string {
  const params = new URLSearchParams()
  if (query.q) params.set('q', query.q)
  if (query.book) params.set('book', query.book)
  if (query.book && query.chapter) params.set('chapter', String(query.chapter))
  if (query.speaker) params.set('speaker', query.speaker)
  if (query.series) params.set('series', query.series)
  if (query.service) params.set('service', query.service)
  if (query.year) params.set('year', String(query.year))
  if (query.sort) params.set('sort', query.sort)
  if (page > 1) params.set('page', String(page))
  const search = params.toString()
  return search ? `${path}?${search}` : path
}

const startOfYear = (year: number) => fromLocal(`${year}-01-01`, '00:00').toISOString()

export type RelatedIds = { speaker?: number | string; series?: number | string }

/**
 * The database query for a search. Passages are matched through the derived bookKeys and
 * chapterKeys only: Cosmos DB would match conditions on two fields of the passages array against
 * different passages. Verse-level matching happens afterwards, in findSermons.
 */
export function sermonWhere(query: SermonQuery, ids: RelatedIds = {}): Where {
  const and: Where[] = []

  if (query.book) {
    const book = bookIndex(query.book)
    and.push(
      query.chapter
        ? { chapterKeys: { equals: book * 1_000 + query.chapter } }
        : { bookKeys: { equals: book } },
    )
  }

  const { reference, text } = query
  const words: Where | undefined = text ? { searchText: { like: text } } : undefined
  if (reference) {
    const chapters = passageChapters(reference)
    const passage: Where =
      chapters.length === 0
        ? { bookKeys: { equals: bookIndex(reference.book) } }
        : chapters.length === 1
          ? { chapterKeys: { equals: chapters[0] } }
          : { chapterKeys: { in: chapters } }
    and.push(words ? { or: [passage, words] } : passage)
  } else if (words) {
    and.push(words)
  }

  if (ids.speaker != null) and.push({ speaker: { equals: ids.speaker } })
  if (ids.series != null) and.push({ series: { equals: ids.series } })
  if (query.service) and.push({ service: { equals: query.service } })
  if (query.year) {
    and.push({
      date: { greater_than_equal: startOfYear(query.year), less_than: startOfYear(query.year + 1) },
    })
  }

  return and.length ? { and } : {}
}

/** Whether any of a sermon's passages overlaps a reference, verse by verse */
export function coversReference(
  passages: Passage[] | null | undefined,
  reference: Passage,
): boolean {
  const wanted = passageRange(reference)
  if (!wanted) return false
  return (passages ?? []).some((passage) => {
    const range = passageRange(passage)
    return Boolean(range && range.start <= wanted.end && range.end >= wanted.start)
  })
}

export type SermonListItem = Pick<
  Sermon,
  'id' | 'title' | 'slug' | 'date' | 'service' | 'passageLabel' | 'speaker' | 'series' | 'audio'
>

export type SermonResults = {
  docs: SermonListItem[]
  totalDocs: number
  page: number
  totalPages: number
}

/** How many published sermons a choice has, and when the latest of them was preached */
export type Tally = { count: number; latest: string }

export type SermonFacets = {
  speakers: (Pick<Speaker, 'id' | 'name' | 'slug'> & Tally)[]
  series: (Pick<Series, 'id' | 'title' | 'slug'> & Tally)[]
  books: BookCode[]
  /** Each book's chapters that have sermons, in order */
  chapters: Partial<Record<BookCode, number[]>>
  services: ({ value: Service } & Tally)[]
  years: number[]
}

/** The ids of a search's speaker and series, from their slugs; an unknown one has none */
export const relatedIds = (
  query: SermonQuery,
  facets: { speakers: Pick<Speaker, 'id' | 'slug'>[]; series: Pick<Series, 'id' | 'slug'>[] },
): RelatedIds => ({
  speaker: facets.speakers.find((s) => s.slug === query.speaker)?.id,
  series: facets.series.find((s) => s.slug === query.series)?.id,
})

// What a sermon list shows. Speakers and series populate only their name or title and slug.
const listSelect = {
  title: true,
  slug: true,
  date: true,
  service: true,
  passageLabel: true,
  speaker: true,
  series: true,
  audio: true,
} as const

// By date, then by id (the order they were entered in), each the same way round. Sermons with the
// same date and time, such as Sunday School classes or Other sermons on one day, then keep one
// order: a page boundary between them never shows one twice and another not at all, and the latest
// sermon is always the same one.
const NEWEST_FIRST = ['-date', '-id']
const OLDEST_FIRST = ['date', 'id']

const listOptions = {
  collection: 'sermons',
  depth: 1,
  draft: false,
  overrideAccess: false,
  populate: { 'sermon-audio': { duration: true, publicId: true, filename: true } },
  select: listSelect,
} as const

/**
 * One page of the sermons matching a search, newest first unless it asks for the oldest. `ids` are
 * from relatedIds. `also` narrows the search further, as the site search does to find titles.
 */
export async function findSermons(
  payload: Payload,
  query: SermonQuery,
  ids: RelatedIds = {},
  limit = SERMONS_PER_PAGE,
  also?: Where,
): Promise<SermonResults> {
  const page = query.page
  const sort = query.sort === 'oldest' ? OLDEST_FIRST : NEWEST_FIRST
  const results = (docs: SermonListItem[], totalDocs: number) => ({
    docs,
    totalDocs,
    page,
    totalPages: Math.ceil(totalDocs / limit),
  })

  // An unknown speaker or series has no sermons, and nothing matches a search for punctuation
  if (
    (query.speaker && ids.speaker == null) ||
    (query.series && ids.series == null) ||
    searchesForNothing(query)
  ) {
    return results([], 0)
  }
  const where = sermonWhere(query, ids)
  if (also) where.and = [...(where.and ?? []), also]
  const reference = query.reference

  if (reference?.startVerse == null) {
    const found = await payload.find({ ...listOptions, limit, page, sort, where })
    return results(found.docs, found.totalDocs)
  }

  // A verse reference: find the sermons on its chapters, keep those whose passages include the
  // verses, then fetch just the page being shown
  const candidates = await payload.find({
    collection: 'sermons',
    depth: 0,
    draft: false,
    overrideAccess: false,
    pagination: false,
    select: { passages: true },
    sort,
    where,
  })
  const matches = candidates.docs.filter((sermon) => coversReference(sermon.passages, reference))
  const pageIds = matches.slice((page - 1) * limit, page * limit).map((sermon) => sermon.id)
  if (!pageIds.length) return results([], matches.length)

  const found = await payload.find({
    ...listOptions,
    pagination: false,
    sort,
    where: { id: { in: pageIds } },
  })
  const order = new Map(pageIds.map((id, index) => [String(id), index]))
  const docs = [...found.docs].sort(
    (a, b) => (order.get(String(a.id)) ?? 0) - (order.get(String(b.id)) ?? 0),
  )
  return results(docs, matches.length)
}

/**
 * The newest published sermon that has a recording, as a list shows it: the home page's "Most
 * Recent Sermon" and the Sermons page's "Latest Sermon", which are both about listening, so the two
 * always show the same one. Until the newest one's recording is uploaded, the one before it (the
 * Sermons page's list already has the new one).
 */
export async function findLatestSermon(payload: Payload): Promise<SermonListItem | null> {
  const found = await payload.find({
    ...listOptions,
    limit: 1,
    pagination: false,
    sort: NEWEST_FIRST,
    where: { audio: { exists: true } },
  })
  return found.docs[0] ?? null
}

/**
 * A published sermon by its slug or, for a signed-in user previewing, its latest draft as they may
 * see it
 */
export async function findSermonBySlug(
  payload: Payload,
  slug: string,
  { user = null }: { user?: TypedUser | null } = {},
): Promise<Sermon | null> {
  const found = await payload.find({
    collection: 'sermons',
    depth: 1,
    ...draftOptions(user, 'sermons'),
    limit: 1,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return found.docs[0] ?? null
}

/** A series by its slug, with its image. Its page lists the sermons through getSermons. */
export async function findSeries(payload: Payload, slug: string): Promise<Series | null> {
  const found = await payload.find({
    collection: 'series',
    depth: 1,
    limit: 1,
    overrideAccess: false,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return found.docs[0] ?? null
}

/** A speaker by their slug, with their photo. Their page lists the sermons through getSermons. */
export async function findSpeaker(payload: Payload, slug: string): Promise<Speaker | null> {
  const found = await payload.find({
    collection: 'speakers',
    depth: 1,
    limit: 1,
    overrideAccess: false,
    pagination: false,
    where: { slug: { equals: slug } },
  })
  return found.docs[0] ?? null
}

/**
 * The choices for the sermon filters: the speakers and series that have published sermons, the
 * books and chapters those sermons preach from (in canon order), their services and the years they
 * were preached (newest first). Speakers, series and services come with their tallies, for the
 * pages that list them.
 */
export async function loadSermonFacets(payload: Payload): Promise<SermonFacets> {
  const [speakers, series, sermons] = await Promise.all([
    payload.find({
      collection: 'speakers',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      select: { name: true, slug: true },
    }),
    payload.find({
      collection: 'series',
      depth: 0,
      overrideAccess: false,
      pagination: false,
      select: { title: true, slug: true },
    }),
    payload.find({
      collection: 'sermons',
      depth: 0,
      draft: false,
      overrideAccess: false,
      pagination: false,
      select: {
        bookKeys: true,
        chapterKeys: true,
        date: true,
        service: true,
        speaker: true,
        series: true,
      },
    }),
  ])

  const books = new Set<number>()
  const chapters = new Set<number>()
  const years = new Set<number>()
  const tallies = new Map<string, Tally>()
  const tally = (key: string, date: string) => {
    const found = tallies.get(key)
    if (!found) tallies.set(key, { count: 1, latest: date })
    else {
      found.count++
      // Payload gives every date as an ISO string in UTC, so they sort as text
      if (date > found.latest) found.latest = date
    }
  }
  for (const sermon of sermons.docs) {
    for (const book of sermon.bookKeys ?? []) books.add(book)
    for (const chapter of sermon.chapterKeys ?? []) chapters.add(chapter)
    if (sermon.date) years.add(Number(localDate(sermon.date).slice(0, 4)))
    const date = sermon.date ?? ''
    if (sermon.service) tally(`service:${sermon.service}`, date)
    // Ids are numbers on SQLite and PostgreSQL, strings on MongoDB
    if (sermon.speaker != null) tally(`speaker:${String(sermon.speaker)}`, date)
    if (sermon.series != null) tally(`series:${String(sermon.series)}`, date)
  }
  // Each document with its tally, leaving out those without sermons
  const tallied = <T extends object>(docs: T[], key: (doc: T) => string) =>
    docs.flatMap((doc) => {
      const found = tallies.get(key(doc))
      return found ? [{ ...doc, ...found }] : []
    })

  // A chapter key is the book's number times 1,000 plus the chapter
  const byBook: SermonFacets['chapters'] = {}
  for (const key of [...chapters].sort((a, b) => a - b)) {
    const code = BOOKS[Math.floor(key / 1_000) - 1]?.code
    if (code) (byBook[code] ??= []).push(key % 1_000)
  }

  const byText = (a: string, b: string) => a.localeCompare(b, 'en', { sensitivity: 'base' })
  return {
    speakers: tallied(speakers.docs, (s) => `speaker:${String(s.id)}`).sort((a, b) =>
      byText(a.name, b.name),
    ),
    series: tallied(series.docs, (s) => `series:${String(s.id)}`).sort((a, b) =>
      byText(a.title, b.title),
    ),
    books: BOOKS.filter((_, index) => books.has(index + 1)).map((book) => book.code),
    chapters: byBook,
    services: tallied(
      SERVICES.map(({ value }) => ({ value })),
      ({ value }) => `service:${value}`,
    ),
    years: [...years].sort((a, b) => b - a),
  }
}

/** Whether each of a search's filters is one of the choices; one that isn't can't find anything */
export function matchesFacets(query: SermonQuery, facets: SermonFacets): boolean {
  const { book, chapter } = query
  return (
    (!query.speaker || facets.speakers.some(({ slug }) => slug === query.speaker)) &&
    (!query.series || facets.series.some(({ slug }) => slug === query.series)) &&
    (!book || facets.books.includes(book)) &&
    (!chapter || Boolean(book && facets.chapters[book]?.includes(chapter))) &&
    (!query.service || facets.services.some(({ value }) => value === query.service)) &&
    (!query.year || facets.years.includes(query.year))
  )
}

/**
 * Whether a list is kept in the data cache: all sermons, or those picked with one filter (a book
 * and chapter count as one), in either order. Run matchesFacets first: it answers any filter that
 * isn't a choice with sermons, so a cached first page is never empty. Nothing typed in the search
 * box is cached: words, passages, or a search for punctuation, which finds nothing.
 */
export function isCachedList(query: SermonQuery, facets: SermonFacets): boolean {
  if (query.q || query.text || query.reference) return false
  const filters = [query.book, query.speaker, query.series, query.service, query.year]
  const count = filters.filter((filter) => filter != null).length
  // Every published sermon has a date, so without years there are none to list yet
  return count === 1 || (count === 0 && facets.years.length > 0)
}

type Published = 'sermons' | 'series' | 'speakers'

/** The slugs of a collection's published documents */
export async function loadSlugs(payload: Payload, collection: Published): Promise<string[]> {
  const found = await payload.find({
    collection,
    depth: 0,
    draft: false,
    overrideAccess: false,
    pagination: false,
    select: { slug: true },
  })
  return found.docs.map((doc) => doc.slug)
}

/** A published sermon's id and title, as visitors see it (curly quotes: src/utilities/typography.ts) */
export type SermonTitle = { id: Sermon['id']; title: string }

/** Every published sermon's title, as visitors see it, for telling apart sermons that share one */
export async function loadSermonTitles(payload: Payload): Promise<SermonTitle[]> {
  const { docs } = await payload.find({
    collection: 'sermons',
    depth: 0,
    draft: false,
    overrideAccess: false,
    pagination: false,
    select: { title: true },
  })
  return docs.map(({ id, title }) => ({ id, title: curlyQuotes(title) }))
}

// Cached until a sermon, speaker or series changes (see revalidateSermon). The hourly refresh
// catches changes that don't revalidate, such as the importer's.
const cacheOptions = { tags: [SERMONS_TAG], revalidate: 3600 }

// Each new cache key writes another file to Next.js' data cache, which nothing clears out, so only
// keys that the published sermons limit are cached: the filter choices, published slugs, and the
// pages that exist of all sermons and of each choice of one filter, in either order. Anything else
// in an address, including other combinations of filters, is answered without the cache.
//
// A cached function never calls another: Next.js skips the cache for the inner one, so it would
// run every time the outer one does.

export const getSermonFacets = cached(
  async () => loadSermonFacets(await payloadClient()),
  ['sermon-facets'],
  cacheOptions,
)

/**
 * Every published sermon's title (loadSermonTitles): a sermon's page adds the date to its title
 * when another has the same one. One list for every page, instead of a lookup for each.
 */
export const getSermonTitles = cached(
  async () => loadSermonTitles(await payloadClient()),
  ['sermon-titles'],
  cacheOptions,
)

/**
 * The newest sermon with a recording (findLatestSermon): the home page's and the Sermons page's,
 * one cached read, so the two never disagree
 */
export const getLatestSermon = cached(
  async () => findLatestSermon(await payloadClient()),
  ['latest-sermon'],
  cacheOptions,
)

// A list picked with the filters, in its order, always keyed the same way. Typed searches are
// never part of it.
const listKey = ({ page, book, chapter, speaker, series, service, year, sort }: SermonQuery) => ({
  page,
  book,
  chapter,
  speaker,
  series,
  service,
  year,
  sort,
})

// Takes the speaker's and series' ids rather than the filter choices, so they're part of the key
const getCachedSermons = cached(
  async (query: ReturnType<typeof listKey>, ids: RelatedIds) =>
    findSermons(await payloadClient(), query, ids),
  ['sermon-list'],
  cacheOptions,
)

/** One page of the sermons matching a search */
export async function getSermons(query: SermonQuery): Promise<SermonResults> {
  const page = query.page
  const facets = await getSermonFacets()
  if (!matchesFacets(query, facets)) return { docs: [], totalDocs: 0, page, totalPages: 0 }
  const ids = relatedIds(query, facets)

  // Typed words and passages are endless, and so are combinations of filters: they're looked up
  // afresh each time
  if (!isCachedList(query, facets)) return findSermons(await payloadClient(), query, ids)

  // The first page tells how many there are. Pages past the end are endless too, and empty.
  const key = listKey(query)
  const first = await getCachedSermons({ ...key, page: 1 }, ids)
  if (page === 1) return first
  return page <= first.totalPages ? getCachedSermons(key, ids) : { ...first, docs: [], page }
}

/**
 * Looks up a published slug through the cache. Any other slug is looked up afresh: it's usually
 * made up, but it may be one published a moment ago that the cached slugs don't list yet. What it
 * finds is also kept under `tags`, for what it holds besides sermon data.
 */
function publishedLookup<T>(
  collection: Published,
  name: string,
  find: (payload: Payload, slug: string) => Promise<T | null>,
  { tags = [] }: { tags?: string[] } = {},
) {
  const slugs = cached(
    async () => loadSlugs(await payloadClient(), collection),
    [`${name}-slugs`],
    cacheOptions,
  )
  const cachedFind = cached(async (slug: string) => find(await payloadClient(), slug), [name], {
    ...cacheOptions,
    tags: [...cacheOptions.tags, ...tags],
  })
  return async (slug: string): Promise<T | null> =>
    (await slugs()).includes(slug) ? cachedFind(slug) : find(await payloadClient(), slug)
}

export const getSermon = publishedLookup('sermons', 'sermon', (payload, slug) =>
  findSermonBySlug(payload, slug),
)

// A series' image and a speaker's photo are filled in, so a change to either in Media shows
export const getSeries = publishedLookup('series', 'sermon-series', findSeries, {
  tags: [MEDIA_TAG],
})

export const getSpeaker = publishedLookup('speakers', 'sermon-speaker', findSpeaker, {
  tags: [MEDIA_TAG],
})

/** Uncached, for a signed-in user's preview of unpublished changes */
export const getSermonDraft = async (slug: string, user: TypedUser) =>
  findSermonBySlug(await payloadClient(), slug, { user })
