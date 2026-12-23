// @vitest-environment node
import type { Payload, Where } from 'payload'
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
  type MockInstance,
} from 'vitest'

import { KEEP_SERMON_TIME } from '@/collections/Sermons/hooks/sermonTime'
import type { Sermon, SermonAudio, User } from '@/payload-types'
import type { Passage } from '@/sermons/bible'
import { kebab, sermonSlug } from '@/sermons/services'
import {
  coversReference,
  findLatestSermon,
  findSermonBySlug,
  findSermons,
  findSeries,
  findSpeaker,
  getLatestSermon,
  getSermon,
  getSermonDraft,
  getSermonFacets,
  getSermons,
  getSeries,
  getSpeaker,
  isCachedList,
  isFiltered,
  loadSermonFacets,
  loadSlugs,
  matchesFacets,
  parseGroupQuery,
  parseSermonQuery,
  relatedIds,
  searchesForNothing,
  searchWords,
  SERMONS_PER_PAGE,
  sermonListPath,
  sermonWhere,
  withoutEmptyParams,
  type SermonFacets,
} from '@/sermons/queries'
import { fileInUse } from '@/sermons/sound/inUse'
import { sermonAudioPath } from '@/sermons/urls'
import { MEDIA_TAG, SERMONS_TAG } from '@/utilities/cacheTags'
import { startTestPayload } from '../helpers/testPayload'

// Stands in for Next.js' data cache, which isn't running here: one entry per function and
// arguments, stored as JSON like the real one, so the tests can see what gets cached
const dataCache = vi.hoisted(() => ({
  functions: [] as { name: string; options: object }[],
  entries: new Map<string, { name: string; args: unknown[]; value: string }>(),
  calls: 0,
}))
vi.mock('next/cache', async () => {
  const { AsyncLocalStorage } = await import('node:async_hooks')
  // The cached function being run, if any. Next.js skips the cache for one called inside another,
  // so the inner one would run every time; here that fails instead.
  const running = new AsyncLocalStorage<string>()
  return {
    unstable_cache: (
      fn: (...args: unknown[]) => Promise<unknown>,
      keyParts: string[],
      options: object,
    ) => {
      const name = keyParts.slice(1).join(',') /* after the build's id (src/utilities/cache.ts) */
      dataCache.functions.push({ name, options })
      return async (...args: unknown[]) => {
        const outer = running.getStore()
        if (outer) throw new Error(`${name} is called inside ${outer}, which Next.js won't cache`)
        dataCache.calls++
        const key = `${name}:${JSON.stringify(args)}`
        if (!dataCache.entries.has(key)) {
          const value = await running.run(name, () => fn(...args))
          dataCache.entries.set(key, { name, args, value: JSON.stringify(value) })
        }
        return JSON.parse(dataCache.entries.get(key)!.value)
      }
    },
    revalidatePath: vi.fn(),
    revalidateTag: vi.fn(),
  }
})

/** The arguments of each cached entry of one function */
const cachedArgs = (name: string) =>
  [...dataCache.entries.values()].filter((entry) => entry.name === name).map(({ args }) => args)

// Every field name used anywhere in a where, to check what reaches the database
const fieldsIn = (where: Where): string[] =>
  Object.entries(where).flatMap(([key, value]) =>
    key === 'and' || key === 'or' ? (value as Where[]).flatMap(fieldsIn) : [key],
  )

describe('parseSermonQuery', () => {
  it('defaults to the first page of everything', () => {
    expect(parseSermonQuery({})).toEqual({ page: 1 })
    expect(isFiltered(parseSermonQuery({}))).toBe(false)
    expect(isFiltered(parseSermonQuery({ page: '3' }))).toBe(false)
  })

  it('normalizes the words of a text search', () => {
    expect(parseSermonQuery({ q: '  Grace,  and   PEACE! ' })).toEqual({
      page: 1,
      q: 'Grace, and PEACE!',
      text: 'grace and peace',
    })
    expect(searchWords('Café “Hope” — hope; self-control')).toBe('cafe hope self-control')
    expect(searchWords('?!')).toBeUndefined()
    expect(searchWords('a b c d e f g h i j')?.split(' ')).toHaveLength(8)
  })

  // Was: such a search had no text, so it listed every sermon, as if nothing had been typed
  it('knows a search with neither words nor a passage in it, which matches nothing', () => {
    for (const q of ['%', '_', '?!', '“”', '🙏', '— …']) {
      const query = parseSermonQuery({ q })
      expect(query).toEqual({ page: 1, q })
      expect(searchesForNothing(query)).toBe(true)
      // Still a search, so the list says so and search engines skip it
      expect(isFiltered(query)).toBe(true)
    }
    for (const params of [{}, { q: '   ' }, { q: 'grace' }, { q: 'John 3:16' }, { q: 'Mark' }]) {
      expect(searchesForNothing(parseSermonQuery(params))).toBe(false)
    }
  })

  it('shortens long searches', () => {
    const query = parseSermonQuery({ q: 'word '.repeat(50) })
    expect(query.q!.length).toBeLessThanOrEqual(100)
    expect(query.text).toBe('word')
  })

  it('treats a Bible reference as a passage, not text', () => {
    expect(parseSermonQuery({ q: 'John 3:16' })).toMatchObject({
      q: 'John 3:16',
      reference: { book: 'John', startChapter: 3, startVerse: 16 },
    })
    expect(parseSermonQuery({ q: 'John 3:16' }).text).toBeUndefined()
    expect(parseSermonQuery({ q: '1 pet 4:12–5:11' }).reference).toMatchObject({
      book: '1Pet',
      startChapter: 4,
      startVerse: 12,
      endChapter: 5,
      endVerse: 11,
    })
  })

  it('also matches a bare book name as text', () => {
    expect(parseSermonQuery({ q: 'Mark' })).toMatchObject({
      reference: { book: 'Mark' },
      text: 'mark',
    })
  })

  it('repairs references that run backwards or past the end of the book', () => {
    expect(parseSermonQuery({ q: 'John 3:16-5' }).reference).toMatchObject({
      book: 'John',
      startChapter: 3,
      startVerse: 16,
      endChapter: undefined,
      endVerse: undefined,
    })
    expect(parseSermonQuery({ q: 'Romans 8-99' }).reference).toMatchObject({
      startChapter: 8,
      endChapter: 16,
    })
  })

  it('accepts a book by code or name, and a chapter only within it', () => {
    expect(parseSermonQuery({ book: 'John', chapter: '3' })).toMatchObject({
      book: 'John',
      chapter: 3,
    })
    expect(parseSermonQuery({ book: '1 corinthians' }).book).toBe('1Cor')
    expect(parseSermonQuery({ book: 'Jude', chapter: '2' }).chapter).toBeUndefined()
    expect(parseSermonQuery({ book: 'John', chapter: '3abc' }).chapter).toBeUndefined()
    expect(parseSermonQuery({ book: 'Hezekiah', chapter: '3' })).toEqual({ page: 1 })
    expect(parseSermonQuery({ chapter: '3' })).toEqual({ page: 1 })
  })

  it('checks slugs, services, years and pages', () => {
    expect(
      parseSermonQuery({
        speaker: 'pastor-smith',
        series: 'romans_2024',
        service: 'evening',
        year: '2024',
        page: '2',
      }),
    ).toEqual({
      speaker: 'pastor-smith',
      series: 'romans_2024',
      service: 'evening',
      year: 2024,
      page: 2,
    })
    expect(
      parseSermonQuery({
        speaker: '<script>',
        series: 'x'.repeat(101),
        service: 'midnight',
        year: '24',
        page: '0',
      }),
    ).toEqual({ page: 1 })
    expect(parseSermonQuery({ year: '3000', page: '-1' })).toEqual({ page: 1 })
    expect(parseSermonQuery({ page: 'abc' })).toEqual({ page: 1 })
    expect(parseSermonQuery({ year: '{"$gt":0}' })).toEqual({ page: 1 })
  })

  it('takes the first of repeated parameters and ignores empty ones', () => {
    expect(parseSermonQuery({ service: ['morning', 'evening'], q: '', book: ' ' })).toEqual({
      page: 1,
      service: 'morning',
    })
  })

  it('lists the oldest first when asked, and otherwise the newest, without a sort', () => {
    expect(parseSermonQuery({ sort: 'oldest' })).toEqual({ page: 1, sort: 'oldest' })
    expect(parseSermonQuery({ sort: ['oldest', 'newest'] })).toEqual({ page: 1, sort: 'oldest' })
    for (const sort of ['newest', 'Oldest', 'name', '', '{"$gt":0}']) {
      expect(parseSermonQuery({ sort })).toEqual({ page: 1 })
    }
    // The order narrows nothing
    expect(isFiltered(parseSermonQuery({ sort: 'oldest' }))).toBe(false)
  })

  it('round-trips through the list address', () => {
    const query = parseSermonQuery({
      q: 'John 3:16',
      book: 'John',
      chapter: '3',
      speaker: 'pastor-smith',
      series: 'gospel-of-john',
      service: 'morning',
      year: '2024',
      sort: 'oldest',
      page: '3',
    })
    const path = sermonListPath(query, query.page)
    expect(path).toBe(
      '/sermons?q=John+3%3A16&book=John&chapter=3&speaker=pastor-smith&series=gospel-of-john&service=morning&year=2024&sort=oldest&page=3',
    )
    expect(parseSermonQuery(Object.fromEntries(new URL(path, 'http://x').searchParams))).toEqual(
      query,
    )
    expect(sermonListPath({})).toBe('/sermons')
    expect(sermonListPath({ series: 'romans' }, 1)).toBe('/sermons?series=romans')
  })

  it('writes the address of a series’, speaker’s or service’s own list', () => {
    const path = '/sermons/speakers/pat'
    expect(sermonListPath({}, 1, path)).toBe(path)
    expect(sermonListPath({ sort: 'oldest' }, 2, path)).toBe(`${path}?sort=oldest&page=2`)
    expect(sermonListPath(parseGroupQuery({ page: '3' }), 3, path)).toBe(`${path}?page=3`)
  })
})

describe('parseGroupQuery', () => {
  it('reads just the page and order, as the page says which sermons it lists', () => {
    expect(parseGroupQuery({})).toEqual({ page: 1 })
    expect(
      parseGroupQuery({ page: '2', sort: 'oldest', q: 'grace', speaker: 'pat', year: '2024' }),
    ).toEqual({ page: 2, sort: 'oldest' })
    expect(parseGroupQuery({ page: 'x', sort: 'newest', service: 'morning' })).toEqual({ page: 1 })
  })
})

describe('withoutEmptyParams', () => {
  it('leaves an address without empty parameters alone', () => {
    expect(withoutEmptyParams({})).toBeUndefined()
    expect(withoutEmptyParams({ q: 'grace', page: '2' })).toBeUndefined()
    expect(withoutEmptyParams({ service: ['morning', 'evening'] })).toBeUndefined()
  })

  it('drops the empty fields of a form sent without JavaScript', () => {
    expect(
      withoutEmptyParams({
        q: '',
        series: '',
        speaker: '',
        service: '',
        book: '',
        chapter: '',
        year: '',
      }),
    ).toBe('/sermons')
    expect(
      withoutEmptyParams({ q: 'John 3:16', series: '', speaker: 'pat', book: ' ', year: '2024' }),
    ).toBe('/sermons?q=John+3%3A16&speaker=pat&year=2024')
  })

  it('drops the first page, and keeps the order and anything else', () => {
    expect(withoutEmptyParams({ page: '1' })).toBe('/sermons')
    expect(withoutEmptyParams({ year: '2024', page: '1', utm_source: 'x' })).toBe(
      '/sermons?year=2024&utm_source=x',
    )
    expect(withoutEmptyParams({ service: ['', 'morning'] })).toBe('/sermons?service=morning')
  })

  it('cleans a series’, speaker’s or service’s own address', () => {
    const path = '/sermons/series/romans'
    expect(withoutEmptyParams({ sort: '', page: '1' }, path)).toBe(path)
    expect(withoutEmptyParams({ sort: 'oldest', page: '1' }, path)).toBe(`${path}?sort=oldest`)
    expect(withoutEmptyParams({ sort: 'oldest', page: '2' }, path)).toBeUndefined()
  })
})

describe('sermonWhere', () => {
  it('matches everything without filters', () => {
    expect(sermonWhere({ page: 1 })).toEqual({})
  })

  it('finds books and chapters through the derived keys', () => {
    expect(sermonWhere({ page: 1, book: 'John' })).toEqual({
      and: [{ bookKeys: { equals: 43 } }],
    })
    expect(sermonWhere({ page: 1, book: 'John', chapter: 3 })).toEqual({
      and: [{ chapterKeys: { equals: 43003 } }],
    })
    expect(sermonWhere(parseSermonQuery({ q: 'John 3:16' }))).toEqual({
      and: [{ chapterKeys: { equals: 43003 } }],
    })
    expect(sermonWhere(parseSermonQuery({ q: 'Romans 8-9' }))).toEqual({
      and: [{ chapterKeys: { in: [45008, 45009] } }],
    })
  })

  it('looks for a bare book name as a book or as text', () => {
    expect(sermonWhere(parseSermonQuery({ q: 'Mark' }))).toEqual({
      and: [{ or: [{ bookKeys: { equals: 41 } }, { searchText: { like: 'mark' } }] }],
    })
  })

  it('searches the normalized text', () => {
    expect(sermonWhere(parseSermonQuery({ q: 'Living WATER' }))).toEqual({
      and: [{ searchText: { like: 'living water' } }],
    })
  })

  it('filters by speaker, series, service and year in church time', () => {
    expect(
      sermonWhere(parseSermonQuery({ service: 'evening', year: '2024' }), {
        speaker: 7,
        series: 'abc',
      }),
    ).toEqual({
      and: [
        { speaker: { equals: 7 } },
        { series: { equals: 'abc' } },
        { service: { equals: 'evening' } },
        {
          // Midnight in Michigan, which is five hours behind UTC in winter
          date: {
            greater_than_equal: '2024-01-01T05:00:00.000Z',
            less_than: '2025-01-01T05:00:00.000Z',
          },
        },
      ],
    })
  })

  it('never queries the passages array itself', () => {
    const where = sermonWhere(
      parseSermonQuery({
        q: '1 Pet 4:12-5:11',
        book: 'Rom',
        chapter: '8',
        service: 'morning',
        year: '2020',
      }),
      { speaker: 1, series: 2 },
    )
    const fields = fieldsIn(where)
    expect(fields).toEqual(['chapterKeys', 'chapterKeys', 'speaker', 'series', 'service', 'date'])
    expect(fields.some((field) => field.startsWith('passages'))).toBe(false)
  })
})

describe('coversReference', () => {
  const john316 = { book: 'John', startChapter: 3, startVerse: 16 }

  it('checks each passage verse by verse', () => {
    expect(
      coversReference([{ book: 'John', startChapter: 3, startVerse: 1, endVerse: 21 }], john316),
    ).toBe(true)
    expect(
      coversReference([{ book: 'John', startChapter: 3, startVerse: 22, endVerse: 36 }], john316),
    ).toBe(false)
    expect(
      coversReference(
        [
          { book: 'Gen', startChapter: 1 },
          { book: 'John', startChapter: 3 },
        ],
        john316,
      ),
    ).toBe(true)
    expect(coversReference([], john316)).toBe(false)
    expect(coversReference(null, john316)).toBe(false)
  })

  it('matches ranges that cross chapters', () => {
    const range = { book: '1Pet', startChapter: 4, startVerse: 12, endChapter: 5, endVerse: 11 }
    expect(coversReference([{ book: '1Pet', startChapter: 5, startVerse: 8 }], range)).toBe(true)
    expect(coversReference([{ book: '1Pet', startChapter: 5, startVerse: 12 }], range)).toBe(false)
  })
})

describe('findSermons paging', () => {
  type Fake = { id: number; passages: Passage[] }
  const facets = { speakers: [{ id: 5, name: 'Pat', slug: 'pat' }], series: [] }
  const search = (payload: Payload, params: Record<string, string>) => {
    const query = parseSermonQuery(params)
    return findSermons(payload, query, relatedIds(query, facets))
  }

  // Stands in for payload.find: returns the candidates, then a page's sermons in a scrambled order
  function fakePayload(sermons: Fake[]) {
    const find = vi.fn(async (args: { select?: object; where?: Where }) => {
      if (args.select && 'passages' in args.select) {
        return { docs: sermons, totalDocs: sermons.length }
      }
      const ids = ((args.where?.id as { in?: number[] })?.in ?? []).slice().reverse()
      return { docs: ids.map((id) => ({ id, title: `Sermon ${id}` })), totalDocs: ids.length }
    })
    return { payload: { find } as unknown as Payload, find }
  }

  // 25 sermons that include John 3:16, between 5 that don't
  const sermons: Fake[] = Array.from({ length: 30 }, (_, i) => ({
    id: i + 1,
    passages:
      i % 6 === 5
        ? [{ book: 'John', startChapter: 3, startVerse: 30 }]
        : [{ book: 'John', startChapter: 3, startVerse: 1, endVerse: 21 }],
  }))
  const covering = sermons.filter((_, i) => i % 6 !== 5).map((s) => s.id)

  it('filters verse references in code and pages through the matches', async () => {
    const { payload, find } = fakePayload(sermons)
    const first = await search(payload, { q: 'John 3:16' })
    expect(first.totalDocs).toBe(25)
    expect(first.totalPages).toBe(2)
    expect(first.docs.map((d) => d.id)).toEqual(covering.slice(0, 20))

    // The candidates come from the chapter, published only; the page is fetched by id
    expect(find.mock.calls[0][0]).toMatchObject({
      draft: false,
      overrideAccess: false,
      pagination: false,
      sort: ['-date', '-id'],
      where: { and: [{ chapterKeys: { equals: 43003 } }] },
    })
    expect(find.mock.calls[1][0]).toMatchObject({
      depth: 1,
      draft: false,
      overrideAccess: false,
      where: { id: { in: covering.slice(0, 20) } },
    })

    const second = await search(payload, { q: 'John 3:16', page: '2' })
    expect(second).toMatchObject({ page: 2, totalDocs: 25, totalPages: 2 })
    expect(second.docs.map((d) => d.id)).toEqual(covering.slice(20))
  })

  it('asks for the candidates and the page oldest first when the search does', async () => {
    const { payload, find } = fakePayload(sermons)
    await search(payload, { q: 'John 3:16', sort: 'oldest' })
    expect(find).toHaveBeenCalledTimes(2)
    expect(find.mock.calls[0][0]).toMatchObject({ pagination: false, sort: ['date', 'id'] })
    expect(find.mock.calls[1][0]).toMatchObject({ depth: 1, sort: ['date', 'id'] })
  })

  it("doesn't fetch a page past the end", async () => {
    const { payload, find } = fakePayload(sermons)
    const past = await search(payload, { q: 'John 3:16', page: '3' })
    expect(past).toEqual({ docs: [], page: 3, totalDocs: 25, totalPages: 2 })
    expect(find).toHaveBeenCalledTimes(1)
  })

  it('lets the database page everything else', async () => {
    const find = vi.fn(async () => ({ docs: [], totalDocs: 45 }))
    const payload = { find } as unknown as Payload
    const result = await search(payload, { book: 'John', speaker: 'pat', page: '2' })
    expect(result).toMatchObject({ page: 2, totalDocs: 45, totalPages: 3 })
    expect(find).toHaveBeenCalledTimes(1)
    expect(find.mock.calls[0]).toMatchObject([
      {
        collection: 'sermons',
        draft: false,
        limit: 20,
        overrideAccess: false,
        page: 2,
        sort: ['-date', '-id'],
        where: { and: [{ bookKeys: { equals: 43 } }, { speaker: { equals: 5 } }] },
      },
    ])

    await search(payload, { speaker: 'pat', sort: 'oldest' })
    expect(find.mock.calls[1]).toMatchObject([{ page: 1, sort: ['date', 'id'] }])
  })

  it('finds nothing for an unknown speaker or series, without asking the database', async () => {
    const find = vi.fn()
    const payload = { find } as unknown as Payload
    expect(await search(payload, { speaker: 'nobody' })).toEqual({
      docs: [],
      page: 1,
      totalDocs: 0,
      totalPages: 0,
    })
    expect(await search(payload, { series: 'none' })).toMatchObject({ totalDocs: 0 })
    // Nor without the ids of the speaker it names
    expect(await findSermons(payload, parseSermonQuery({ speaker: 'pat' }))).toMatchObject({
      totalDocs: 0,
    })
    expect(find).not.toHaveBeenCalled()
  })

  it('finds nothing for a search for punctuation, without asking the database', async () => {
    const find = vi.fn()
    const payload = { find } as unknown as Payload
    const searches: Record<string, string>[] = [{ q: '%' }, { q: '?!', speaker: 'pat' }]
    for (const params of searches) {
      expect(await search(payload, params)).toEqual({
        docs: [],
        page: 1,
        totalDocs: 0,
        totalPages: 0,
      })
    }
    expect(find).not.toHaveBeenCalled()
  })
})

const tally = { count: 1, latest: '2025-01-05T16:00:00.000Z' }
const choices: SermonFacets = {
  speakers: [{ id: 1, name: 'Pat', slug: 'pat', ...tally }],
  series: [{ id: 2, title: 'Romans', slug: 'romans', ...tally }],
  books: ['John', 'Rom'],
  chapters: { John: [3], Rom: [1, 8] },
  services: [
    { value: 'morning', ...tally },
    { value: 'evening', ...tally },
  ],
  years: [2025, 2024],
}

describe('matchesFacets', () => {
  it('accepts searches whose filters are all choices', () => {
    expect(matchesFacets(parseSermonQuery({}), choices)).toBe(true)
    expect(matchesFacets(parseSermonQuery({ q: 'grace', service: 'evening' }), choices)).toBe(true)
    expect(
      matchesFacets(
        parseSermonQuery({
          speaker: 'pat',
          series: 'romans',
          book: 'Rom',
          chapter: '8',
          year: '2024',
        }),
        choices,
      ),
    ).toBe(true)
  })

  it('rejects a speaker, series, book, chapter, service or year without sermons', () => {
    for (const params of [
      { speaker: 'nobody' },
      { series: 'none' },
      { book: 'Obad' },
      { book: 'Rom', chapter: '3' },
      { book: 'John', chapter: '8' },
      { service: 'sunday-school' },
      { year: '1999' },
      { speaker: 'pat', series: 'romans', year: '2023' },
    ]) {
      expect(matchesFacets(parseSermonQuery(params), choices)).toBe(false)
    }
  })
})

describe('isCachedList', () => {
  it('caches all sermons and the lists picked with one filter', () => {
    for (const params of [
      {},
      { page: '3' },
      { speaker: 'pat' },
      { series: 'romans' },
      { book: 'Rom' },
      { book: 'Rom', chapter: '8', page: '2' },
      { service: 'evening' },
      { year: '2024' },
      // In either order
      { sort: 'oldest' },
      { speaker: 'pat', sort: 'oldest', page: '2' },
    ]) {
      expect(isCachedList(parseSermonQuery(params), choices)).toBe(true)
    }
  })

  it('looks up combinations of filters and typed searches afresh', () => {
    for (const params of [
      { speaker: 'pat', series: 'romans' },
      { speaker: 'pat', series: 'romans', sort: 'oldest' },
      { q: 'grace', sort: 'oldest' },
      { book: 'Rom', chapter: '8', year: '2024' },
      { service: 'evening', year: '2024' },
      { q: 'grace' },
      { q: 'Rom 8' },
      { q: 'grace', speaker: 'pat' },
      // Punctuation alone finds nothing (searchesForNothing), but isn't the list it was typed in
      { q: '?!' },
      { q: '%', speaker: 'pat' },
    ]) {
      expect(isCachedList(parseSermonQuery(params), choices)).toBe(false)
    }
  })

  it("doesn't cache an empty list of all sermons", () => {
    const none = { ...choices, speakers: [], series: [], books: [], chapters: {}, years: [] }
    expect(isCachedList(parseSermonQuery({}), none)).toBe(false)
  })
})

describe('cached queries', () => {
  it('fail when one is called inside another, which Next.js would run afresh every time', async () => {
    const { cached } = await import('@/utilities/cache')
    const inner = cached(async () => 1, ['test-inner'], {})
    const outer = cached(async () => inner(), ['test-outer'], {})
    await expect(outer()).rejects.toThrow('test-inner is called inside test-outer')
    expect(await inner()).toBe(1)
  })

  it('keep everything under the sermons tag for an hour at most', () => {
    const caches = dataCache.functions.filter(({ name }) => name.startsWith('sermon'))
    expect(caches.map(({ name }) => name).sort()).toEqual([
      'sermon',
      'sermon-facets',
      'sermon-list',
      'sermon-series',
      'sermon-series-slugs',
      'sermon-slugs',
      'sermon-speaker',
      'sermon-speaker-slugs',
      'sermon-titles',
    ])
    for (const { name, options } of caches) {
      // A series' image and a speaker's photo come from Media, so a change there shows on their pages
      const media = name === 'sermon-series' || name === 'sermon-speaker'
      expect(options).toEqual({
        tags: media ? [SERMONS_TAG, MEDIA_TAG] : [SERMONS_TAG],
        revalidate: 3600,
      })
    }
    // The home page's newest sermon too
    expect(dataCache.functions.find(({ name }) => name === 'latest-sermon')?.options).toEqual({
      tags: [SERMONS_TAG],
      revalidate: 3600,
    })
  })
})

describe('sermon queries on a database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let facets: SermonFacets
  const slugs: Record<string, string> = {}
  const ids: Record<string, number> = {}
  // The times as given: one is off its service's time, as a sermon timed by hand before can be
  const context = { disableRevalidate: true, [KEEP_SERMON_TIME]: true }
  // Drafts are only read for a signed-in user
  let editor: User

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermon-queries'))
    editor = await payload.create({
      collection: 'users',
      data: {
        email: 'editor@example.com',
        name: 'Ed Editor',
        password: 'test-password',
        roles: ['sermons'],
      },
    })

    const speaker = (name: string) =>
      payload.create({ collection: 'speakers', data: { name, slug: kebab(name) }, context })
    const series = (title: string) =>
      payload.create({ collection: 'series', data: { title, slug: kebab(title) }, context })
    const andrew = await speaker('Andrew Adams')
    const beth = await speaker('Beth Brown')
    const carl = await speaker('Carl Draft')
    const john = await series('The Gospel of John')
    const hidden = await series('Coming Soon')
    for (const [key, doc] of Object.entries({ andrew, beth, carl, john, hidden })) {
      slugs[key] = doc.slug
      ids[key] = doc.id
    }

    const sermon = async (
      key: string,
      data: {
        title: string
        date: string
        service: 'sunday-school' | 'morning' | 'evening' | 'other'
        speaker: number
        series?: number
        passages: NonNullable<Sermon['passages']>
        description?: string
      },
      draft = false,
    ) => {
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          ...data,
          slug: sermonSlug(data.date, data.title),
          _status: draft ? 'draft' : 'published',
        },
        draft,
        context,
      })
      slugs[key] = doc.slug
    }

    await sermon('bornAgain', {
      title: 'Born Again',
      date: '2024-03-10T15:00:00.000Z',
      service: 'morning',
      speaker: andrew.id,
      series: john.id,
      passages: [{ book: 'John', startChapter: 3, startVerse: 1, endVerse: 21 }],
    })
    await sermon('soLoved', {
      title: 'God So Loved the World',
      date: '2025-01-05T23:00:00.000Z',
      service: 'evening',
      speaker: beth.id,
      passages: [{ book: 'John', startChapter: 3, startVerse: 16, endVerse: 18 }],
    })
    await sermon('livingWater', {
      title: 'Living Water',
      date: '2025-02-02T16:00:00.000Z',
      service: 'morning',
      speaker: andrew.id,
      series: john.id,
      passages: [{ book: 'John', startChapter: 4, startVerse: 1, endVerse: 26 }],
    })
    // 10 pm on New Year's Eve in Michigan, already 2024 in UTC
    await sermon('graceAlone', {
      title: 'Saved by Grace',
      date: '2024-01-01T03:00:00.000Z',
      service: 'sunday-school',
      speaker: beth.id,
      passages: [{ book: 'Eph', startChapter: 2, startVerse: 1, endVerse: 10 }],
    })
    await sermon('nicodemus', {
      title: 'A Night Visit',
      date: '2024-06-01T16:00:00.000Z',
      service: 'other',
      speaker: andrew.id,
      passages: [{ book: 'John', startChapter: 3 }],
    })
    await sermon('blameless', {
      title: 'Mark the Blameless',
      date: '2023-05-07T15:00:00.000Z',
      service: 'morning',
      speaker: beth.id,
      passages: [{ book: 'Ps', startChapter: 37, startVerse: 37 }],
    })
    await sermon('beginning', {
      title: 'The Beginning of the Gospel',
      date: '2023-09-10T15:00:00.000Z',
      service: 'morning',
      speaker: andrew.id,
      passages: [{ book: 'Mark', startChapter: 1, startVerse: 1, endVerse: 15 }],
      description: 'Water and the Spirit at the Jordan',
    })
    await sermon(
      'draft',
      {
        title: 'Secret Draft',
        date: '2025-03-01T16:00:00.000Z',
        service: 'morning',
        speaker: carl.id,
        series: hidden.id,
        passages: [{ book: 'John', startChapter: 3, startVerse: 16 }],
      },
      true,
    )

    facets = await loadSermonFacets(payload)
  })

  afterAll(async () => {
    await stop?.()
  })

  const titles = async (params: Record<string, string>, limit?: number) => {
    const query = parseSermonQuery(params)
    const result = await findSermons(payload, query, relatedIds(query, facets), limit)
    return result.docs.map((doc) => doc.title)
  }

  it('lists published sermons newest first', async () => {
    expect(await titles({})).toEqual([
      'Living Water',
      'God So Loved the World',
      'A Night Visit',
      'Born Again',
      'Saved by Grace',
      'The Beginning of the Gospel',
      'Mark the Blameless',
    ])
  })

  it('lists them oldest first when asked', async () => {
    expect(await titles({ sort: 'oldest' })).toEqual([
      'Mark the Blameless',
      'The Beginning of the Gospel',
      'Saved by Grace',
      'Born Again',
      'A Night Visit',
      'God So Loved the World',
      'Living Water',
    ])
    expect(await titles({ series: slugs.john, sort: 'oldest' })).toEqual([
      'Born Again',
      'Living Water',
    ])
  })

  it('pages in the database, in either order', async () => {
    const page2 = await findSermons(payload, parseSermonQuery({ page: '2' }), {}, 3)
    expect(page2).toMatchObject({ page: 2, totalDocs: 7, totalPages: 3 })
    expect(page2.docs.map((doc) => doc.title)).toEqual([
      'Born Again',
      'Saved by Grace',
      'The Beginning of the Gospel',
    ])
    const oldest = await findSermons(
      payload,
      parseSermonQuery({ page: '2', sort: 'oldest' }),
      {},
      3,
    )
    expect(oldest).toMatchObject({ page: 2, totalDocs: 7, totalPages: 3 })
    expect(oldest.docs.map((doc) => doc.title)).toEqual([
      'Born Again',
      'A Night Visit',
      'God So Loved the World',
    ])
  })

  it('returns what a list shows', async () => {
    const [doc] = (await findSermons(payload, parseSermonQuery({ q: 'Born again' }))).docs
    expect(doc).toMatchObject({
      title: 'Born Again',
      slug: slugs.bornAgain,
      date: '2024-03-10T15:00:00.000Z',
      service: 'morning',
      passageLabel: 'John 3:1–21',
      speaker: { name: 'Andrew Adams', slug: slugs.andrew },
      series: { title: 'The Gospel of John', slug: slugs.john },
    })
    expect(doc.audio ?? null).toBeNull()
    expect(doc).not.toHaveProperty('searchText')
    expect(doc).not.toHaveProperty('outline')
  })

  it('finds sermons on a verse, and on whole chapters', async () => {
    expect(await titles({ q: 'John 3:16' })).toEqual([
      'God So Loved the World',
      'A Night Visit',
      'Born Again',
    ])
    expect(await titles({ q: 'jn 3:22' })).toEqual(['A Night Visit'])
    expect(await titles({ q: 'John 3' })).toEqual([
      'God So Loved the World',
      'A Night Visit',
      'Born Again',
    ])
    expect(await titles({ q: 'John 3-4' })).toHaveLength(4)
    expect(await titles({ q: 'John 4:30' })).toEqual([])
  })

  it('pages through verse matches', async () => {
    const page1 = await findSermons(payload, parseSermonQuery({ q: 'John 3:16' }), {}, 2)
    const page2 = await findSermons(payload, parseSermonQuery({ q: 'John 3:16', page: '2' }), {}, 2)
    expect(page1).toMatchObject({ totalDocs: 3, totalPages: 2 })
    expect(page1.docs.map((doc) => doc.title)).toEqual(['God So Loved the World', 'A Night Visit'])
    expect(page2.docs.map((doc) => doc.title)).toEqual(['Born Again'])
  })

  it('pages through verse matches oldest first', async () => {
    const page = (n: string) => parseSermonQuery({ q: 'John 3:16', sort: 'oldest', page: n })
    const page1 = await findSermons(payload, page('1'), {}, 2)
    const page2 = await findSermons(payload, page('2'), {}, 2)
    expect(page1).toMatchObject({ totalDocs: 3, totalPages: 2 })
    expect(page1.docs.map((doc) => doc.title)).toEqual(['Born Again', 'A Night Visit'])
    expect(page2.docs.map((doc) => doc.title)).toEqual(['God So Loved the World'])
  })

  it('filters by book and chapter', async () => {
    expect(await titles({ book: 'John' })).toEqual([
      'Living Water',
      'God So Loved the World',
      'A Night Visit',
      'Born Again',
    ])
    expect(await titles({ book: 'John', chapter: '4' })).toEqual(['Living Water'])
  })

  it('searches the words of titles, descriptions and names', async () => {
    expect(await titles({ q: 'grace' })).toEqual(['Saved by Grace'])
    expect(await titles({ q: 'WATER living' })).toEqual(['Living Water'])
    expect(await titles({ q: 'water' })).toEqual(['Living Water', 'The Beginning of the Gospel'])
    expect(await titles({ q: 'beth' })).toHaveLength(3)
    expect(await titles({ q: 'secret' })).toEqual([])
  })

  it('matches a bare book name as a book or as a word', async () => {
    expect(await titles({ q: 'Mark' })).toEqual([
      'The Beginning of the Gospel',
      'Mark the Blameless',
    ])
  })

  it('filters by speaker, series, service and year', async () => {
    expect(await titles({ speaker: slugs.andrew })).toEqual([
      'Living Water',
      'A Night Visit',
      'Born Again',
      'The Beginning of the Gospel',
    ])
    expect(await titles({ series: slugs.john })).toEqual(['Living Water', 'Born Again'])
    expect(await titles({ service: 'evening' })).toEqual(['God So Loved the World'])
    expect(await titles({ year: '2023' })).toEqual([
      'Saved by Grace',
      'The Beginning of the Gospel',
      'Mark the Blameless',
    ])
    expect(await titles({ year: '2024' })).toEqual(['A Night Visit', 'Born Again'])
    expect(await titles({ speaker: slugs.andrew, q: 'John 3:16' })).toEqual([
      'A Night Visit',
      'Born Again',
    ])
  })

  it('keeps drafts and their speakers and series out of public results', async () => {
    expect(await titles({ speaker: slugs.carl })).toEqual([])
    expect(await titles({ series: slugs.hidden })).toEqual([])
    expect(await titles({ speaker: 'nobody' })).toEqual([])
  })

  it('lists the filter choices that have sermons, with how many and the latest', () => {
    expect(facets).toEqual({
      speakers: [
        {
          id: ids.andrew,
          name: 'Andrew Adams',
          slug: slugs.andrew,
          count: 4,
          latest: '2025-02-02T16:00:00.000Z',
        },
        {
          id: ids.beth,
          name: 'Beth Brown',
          slug: slugs.beth,
          count: 3,
          latest: '2025-01-05T23:00:00.000Z',
        },
      ],
      series: [
        {
          id: ids.john,
          title: 'The Gospel of John',
          slug: slugs.john,
          count: 2,
          latest: '2025-02-02T16:00:00.000Z',
        },
      ],
      books: ['Ps', 'Mark', 'John', 'Eph'],
      chapters: { Ps: [37], Mark: [1], John: [3, 4], Eph: [2] },
      services: [
        { value: 'sunday-school', count: 1, latest: '2024-01-01T03:00:00.000Z' },
        { value: 'morning', count: 4, latest: '2025-02-02T16:00:00.000Z' },
        { value: 'evening', count: 1, latest: '2025-01-05T23:00:00.000Z' },
        { value: 'other', count: 1, latest: '2024-06-01T16:00:00.000Z' },
      ],
      years: [2025, 2024, 2023],
    })
  })

  it('finds a sermon by slug, and drafts only for a signed-in user', async () => {
    const sermon = await findSermonBySlug(payload, slugs.bornAgain)
    expect(sermon).toMatchObject({
      title: 'Born Again',
      speaker: { name: 'Andrew Adams' },
      series: { title: 'The Gospel of John' },
    })
    expect(await findSermonBySlug(payload, slugs.draft)).toBeNull()
    expect(await findSermonBySlug(payload, slugs.draft, { user: editor })).toMatchObject({
      title: 'Secret Draft',
    })
    expect(await findSermonBySlug(payload, 'no-such-sermon')).toBeNull()
  })

  it('finds a series or speaker by slug, with or without published sermons', async () => {
    expect(await findSeries(payload, slugs.john)).toMatchObject({ title: 'The Gospel of John' })
    expect(await findSeries(payload, slugs.hidden)).toMatchObject({ title: 'Coming Soon' })
    expect(await findSpeaker(payload, slugs.beth)).toMatchObject({ name: 'Beth Brown' })
    expect(await findSpeaker(payload, slugs.carl)).toMatchObject({ name: 'Carl Draft' })
    expect(await findSeries(payload, 'no-such-series')).toBeNull()
    expect(await findSpeaker(payload, 'nobody')).toBeNull()
  })

  it('lists the slugs that are published', async () => {
    const sermons = await loadSlugs(payload, 'sermons')
    expect(sermons).toHaveLength(7)
    expect(sermons).toContain(slugs.bornAgain)
    expect(sermons).not.toContain(slugs.draft)
    expect((await loadSlugs(payload, 'series')).sort()).toEqual([slugs.hidden, slugs.john].sort())
    expect(await loadSlugs(payload, 'speakers')).toHaveLength(3)
  })

  describe('through the data cache', () => {
    let find: MockInstance<Payload['find']>
    const titlesOf = ({ docs }: { docs: { title: string }[] }) => docs.map((doc) => doc.title)

    beforeEach(() => {
      dataCache.entries.clear()
      find = vi.spyOn(payload, 'find')
    })

    afterEach(() => {
      find.mockRestore()
    })

    it('answers filters that match no choice without the database or the cache', async () => {
      await getSermonFacets()
      find.mockClear()
      for (const params of [
        { speaker: 'nobody' },
        { speaker: slugs.carl, page: '2' },
        { series: slugs.hidden },
        { book: 'Obad' },
        // No sermons on John 5, or on Mark 2
        { book: 'John', chapter: '5' },
        { book: 'Mark', chapter: '2', speaker: slugs.andrew },
        { year: '1999' },
        { q: 'grace', year: '1999' },
        { q: 'John 3:16', book: 'Gen' },
      ]) {
        expect(await getSermons(parseSermonQuery(params))).toMatchObject({
          docs: [],
          totalDocs: 0,
          totalPages: 0,
        })
      }
      expect(find).not.toHaveBeenCalled()
      expect(cachedArgs('sermon-list')).toEqual([])
    })

    it('caches a list picked with a filter once, whatever was typed', async () => {
      const query = parseSermonQuery({ speaker: slugs.andrew })
      const first = await getSermons(query)
      expect(find).toHaveBeenCalled()
      expect(titlesOf(first)).toEqual([
        'Living Water',
        'A Night Visit',
        'Born Again',
        'The Beginning of the Gospel',
      ])
      // Keyed by the speaker's id too, which the list is looked up by
      expect(cachedArgs('sermon-list')).toEqual([
        [{ page: 1, speaker: slugs.andrew }, { speaker: ids.andrew }],
      ])

      find.mockClear()
      expect(await getSermons(query)).toEqual(first)
      expect(find).not.toHaveBeenCalled()
      expect(cachedArgs('sermon-list')).toHaveLength(1)
    })

    // Was: typed text with no words or passage in it was ignored, so it listed the same sermons
    it('finds nothing for a search for punctuation, without the database or the cache', async () => {
      await getSermonFacets()
      find.mockClear()
      for (const params of [
        { q: '%' },
        { q: '?!', speaker: slugs.andrew },
        { q: '_', page: '2' },
      ]) {
        expect(await getSermons(parseSermonQuery(params))).toMatchObject({
          docs: [],
          totalDocs: 0,
          totalPages: 0,
        })
      }
      expect(find).not.toHaveBeenCalled()
      expect(cachedArgs('sermon-list')).toEqual([])
    })

    it('caches all sermons and each choice of one filter', async () => {
      const lists = [
        {},
        { speaker: slugs.beth },
        { series: slugs.john },
        { book: 'John' },
        { book: 'John', chapter: '3' },
        { service: 'evening' },
        { year: '2024' },
      ]
      const found: string[][] = []
      for (const params of lists) found.push(titlesOf(await getSermons(parseSermonQuery(params))))
      expect(found[4]).toEqual(['God So Loved the World', 'A Night Visit', 'Born Again'])
      expect(found.every((list) => list.length > 0)).toBe(true)
      expect(cachedArgs('sermon-list')).toEqual([
        [{ page: 1 }, {}],
        [{ page: 1, speaker: slugs.beth }, { speaker: ids.beth }],
        [{ page: 1, series: slugs.john }, { series: ids.john }],
        [{ page: 1, book: 'John' }, {}],
        [{ page: 1, book: 'John', chapter: 3 }, {}],
        [{ page: 1, service: 'evening' }, {}],
        [{ page: 1, year: 2024 }, {}],
      ])
    })

    it('caches each order of a list under its own key', async () => {
      const newest = await getSermons(parseSermonQuery({ speaker: slugs.andrew }))
      const oldest = await getSermons(parseSermonQuery({ speaker: slugs.andrew, sort: 'oldest' }))
      expect(titlesOf(oldest)).toEqual([...titlesOf(newest)].reverse())
      expect(cachedArgs('sermon-list')).toEqual([
        [{ page: 1, speaker: slugs.andrew }, { speaker: ids.andrew }],
        [{ page: 1, speaker: slugs.andrew, sort: 'oldest' }, { speaker: ids.andrew }],
      ])
    })

    it('looks up combinations of filters afresh, without caching them', async () => {
      const query = parseSermonQuery({ speaker: slugs.andrew, service: 'morning' })
      const first = await getSermons(query)
      expect(titlesOf(first)).toEqual(['Living Water', 'Born Again', 'The Beginning of the Gospel'])
      expect(
        titlesOf(await getSermons(parseSermonQuery({ book: 'John', chapter: '3', year: '2024' }))),
      ).toEqual(['A Night Visit', 'Born Again'])
      expect(await getSermons({ ...query, page: 2 })).toMatchObject({ docs: [], totalDocs: 3 })

      find.mockClear()
      expect(await getSermons(query)).toEqual(first)
      expect(find).toHaveBeenCalled()
      expect(cachedArgs('sermon-list')).toEqual([])
    })

    it('leaves typed words and passages out of the cache', async () => {
      expect(titlesOf(await getSermons(parseSermonQuery({ q: 'grace' })))).toEqual([
        'Saved by Grace',
      ])
      expect(
        titlesOf(await getSermons(parseSermonQuery({ q: 'John 3:16', speaker: slugs.andrew }))),
      ).toEqual(['A Night Visit', 'Born Again'])
      expect(titlesOf(await getSermons(parseSermonQuery({ q: 'John 3' })))).toHaveLength(3)
      expect(cachedArgs('sermon-list')).toEqual([])
    })

    it("doesn't cache pages past the end, or look them up", async () => {
      const page = (n: string) => parseSermonQuery({ book: 'John', page: n })
      expect(await getSermons(page('2'))).toEqual({
        docs: [],
        page: 2,
        totalDocs: 4,
        totalPages: 1,
      })
      find.mockClear()
      expect(await getSermons(page('9999'))).toEqual({
        docs: [],
        page: 9999,
        totalDocs: 4,
        totalPages: 1,
      })
      expect(find).not.toHaveBeenCalled()
      // Only the first page, which tells how many pages there are
      expect(cachedArgs('sermon-list')).toEqual([[{ page: 1, book: 'John' }, {}]])
    })

    it('caches published sermons, series and speakers by slug', async () => {
      expect(await getSermon(slugs.bornAgain)).toMatchObject({ title: 'Born Again' })
      expect(await getSeries(slugs.john)).toMatchObject({ title: 'The Gospel of John' })
      expect(await getSpeaker(slugs.beth)).toMatchObject({ name: 'Beth Brown' })
      expect(cachedArgs('sermon')).toEqual([[slugs.bornAgain]])
      expect(cachedArgs('sermon-series')).toEqual([[slugs.john]])
      expect(cachedArgs('sermon-speaker')).toEqual([[slugs.beth]])

      find.mockClear()
      expect(await getSermon(slugs.bornAgain)).toMatchObject({ title: 'Born Again' })
      expect(find).not.toHaveBeenCalled()
    })

    it("doesn't cache slugs that aren't published", async () => {
      expect(await getSermon('no-such-sermon')).toBeNull()
      expect(await getSermon(slugs.draft)).toBeNull()
      expect(await getSeries('no-such-series')).toBeNull()
      expect(await getSpeaker('nobody')).toBeNull()
      expect(cachedArgs('sermon')).toEqual([])
      expect(cachedArgs('sermon-series')).toEqual([])
      expect(cachedArgs('sermon-speaker')).toEqual([])
      // Just one list of slugs for each
      expect(cachedArgs('sermon-slugs')).toEqual([[]])
      expect(cachedArgs('sermon-series-slugs')).toEqual([[]])
      expect(cachedArgs('sermon-speaker-slugs')).toEqual([[]])
    })

    it('finds a sermon published since the slugs were cached, without caching it', async () => {
      await getSermon(slugs.bornAgain)
      const doc = await payload.create({
        collection: 'sermons',
        data: {
          title: 'Just Published',
          slug: sermonSlug('2025-04-06T15:00:00.000Z', 'Just Published'),
          date: '2025-04-06T15:00:00.000Z',
          service: 'morning',
          speaker: ids.beth,
          passages: [{ book: 'Rom', startChapter: 1 }],
          _status: 'published',
        },
        context,
      })
      try {
        expect(await getSermon(doc.slug)).toMatchObject({ title: 'Just Published' })
        expect(cachedArgs('sermon')).toEqual([[slugs.bornAgain]])
      } finally {
        await payload.delete({ collection: 'sermons', id: doc.id, context })
      }
    })

    it('reads previews afresh', async () => {
      const calls = dataCache.calls
      expect(await getSermonDraft(slugs.draft, editor)).toMatchObject({ title: 'Secret Draft' })
      expect(dataCache.calls).toBe(calls)
    })

    describe('with more than a page of sermons', () => {
      let filler: { id: number; slug: string }

      beforeAll(async () => {
        filler = await payload.create({
          collection: 'series',
          data: { title: 'Songs of Ascents', slug: 'songs-of-ascents' },
          context,
        })
        for (let i = 0; i <= SERMONS_PER_PAGE; i++) {
          await payload.create({
            collection: 'sermons',
            data: {
              title: `Psalm ${120 + i}`,
              slug: `psalm-${120 + i}`,
              date: new Date(Date.UTC(2022, 0, 2 + 7 * i, 16)).toISOString(),
              service: 'morning',
              speaker: ids.beth,
              series: filler.id,
              passages: [{ book: 'Ps', startChapter: 120 + i }],
              _status: 'published',
            },
            context,
          })
        }
      })

      afterAll(async () => {
        await payload.delete({
          collection: 'sermons',
          where: { series: { equals: filler.id } },
          context,
        })
        await payload.delete({ collection: 'series', id: filler.id, context })
      })

      it('caches the pages that exist, and only those', async () => {
        const page = (n: string) => parseSermonQuery({ series: filler.slug, page: n })
        const second = await getSermons(page('2'))
        expect(second).toMatchObject({ page: 2, totalDocs: 21, totalPages: 2 })
        expect(titlesOf(second)).toEqual(['Psalm 120'])
        expect(cachedArgs('sermon-list')).toEqual([
          [{ page: 1, series: filler.slug }, { series: filler.id }],
          [{ page: 2, series: filler.slug }, { series: filler.id }],
        ])

        find.mockClear()
        expect(await getSermons(page('2'))).toEqual(second)
        expect(await getSermons(page('3'))).toEqual({
          docs: [],
          page: 3,
          totalDocs: 21,
          totalPages: 2,
        })
        expect(find).not.toHaveBeenCalled()
        expect(cachedArgs('sermon-list')).toHaveLength(2)
      })

      it('pages oldest first from the first psalm to the last', async () => {
        const page = (n: string) =>
          parseSermonQuery({ series: filler.slug, sort: 'oldest', page: n })
        const first = await getSermons(page('1'))
        expect(first).toMatchObject({ page: 1, totalDocs: 21, totalPages: 2 })
        expect(titlesOf(first).slice(0, 2)).toEqual(['Psalm 120', 'Psalm 121'])
        expect(titlesOf(await getSermons(page('2')))).toEqual(['Psalm 140'])
        expect(cachedArgs('sermon-list')).toEqual([
          [{ page: 1, series: filler.slug, sort: 'oldest' }, { series: filler.id }],
          [{ page: 2, series: filler.slug, sort: 'oldest' }, { series: filler.id }],
        ])
      })
    })
  })

  // Last: it gives some of the sermons above recordings
  describe('the newest sermon with a recording', () => {
    const recording = async (filename: string) => {
      const now = new Date().toISOString()
      // Straight into the database: a real upload would store a file and fetch it for its length
      return (await payload.db.create({
        collection: 'sermon-audio',
        data: {
          filename,
          publicId: `id-${filename.replace(/\W/g, '')}`,
          filesize: 1000,
          mimeType: 'audio/mpeg',
          duration: 2700,
          createdAt: now,
          updatedAt: now,
        },
      })) as { id: number }
    }
    const giveRecording = async (slug: string, filename: string, draft = false) => {
      const [sermon] = (
        await payload.find({
          collection: 'sermons',
          where: { slug: { equals: slug } },
          draft,
          limit: 1,
          depth: 0,
        })
      ).docs
      const { id } = await recording(filename)
      await payload.update({
        collection: 'sermons',
        id: sermon.id,
        data: { audio: id },
        draft,
        context,
      })
    }

    it('is none while no published sermon has one', async () => {
      expect(await findLatestSermon(payload)).toBeNull()
    })

    it('skips newer sermons without one, and drafts', async () => {
      await giveRecording(slugs.bornAgain, 'born-again.mp3')
      await giveRecording(slugs.soLoved, 'so-loved.m4a')
      // Newer than both, but not published
      await giveRecording(slugs.draft, 'secret.mp3', true)

      // Living Water is newer, but has no recording yet
      const latest = await findLatestSermon(payload)
      expect(latest).toMatchObject({
        title: 'God So Loved the World',
        slug: slugs.soLoved,
        date: '2025-01-05T23:00:00.000Z',
        speaker: { name: 'Beth Brown', slug: slugs.beth },
        audio: { publicId: 'id-solovedm4a', filename: 'so-loved.m4a', duration: 2700 },
      })
      expect(latest).not.toHaveProperty('searchText')
      expect(await getLatestSermon()).toMatchObject({ title: 'God So Loved the World' })
    })

    // Which of the original and the cleaned-up copy a list shows the length and address of
    it('says which file of a recording is in use', async () => {
      const audio = (await findLatestSermon(payload))!.audio as SermonAudio
      await payload.db.updateOne({
        collection: 'sermon-audio',
        id: audio.id,
        data: { cleaned: { file: 'cleaned/x.mp3', filesize: 900, duration: 2600 } },
      })
      const latest = (await findLatestSermon(payload))!
      const listed = (await findSermons(payload, parseSermonQuery({ q: latest.title }))).docs[0]
      for (const sermon of [latest, listed]) {
        const found = sermon.audio as SermonAudio
        expect(fileInUse(found)).toMatchObject({ duration: 2600, extension: '.mp3', cleaned: true })
        expect(sermonAudioPath(found)).toBe('/sermons/audio/id-solovedm4a.mp3')
      }
    })
  })
})
