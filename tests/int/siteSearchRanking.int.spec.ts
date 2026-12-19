// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import {
  SEARCH_SERMON_LIMIT,
  searchSermons,
  titleMatches,
} from '@/app/(frontend)/search/searchSermons'
import type { Sermon } from '@/payload-types'
import { sermonSlug } from '@/sermons/services'

import { startTestPayload } from '../helpers/testPayload'

// Outside Next.js there's no data cache: cached functions just run
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('titleMatches', () => {
  it('finds each word anywhere in a title, ignoring case, accents and curly quotes', () => {
    expect(titleMatches('A Foundation in Grace', 'grace')).toBe(true)
    expect(titleMatches('Grace and Peace', 'peace grace')).toBe(true)
    expect(titleMatches('God’s Promises', "god's")).toBe(true)
    expect(titleMatches('Café Conversations', 'cafe')).toBe(true)
    expect(titleMatches('Saved by Grace', 'grace peace')).toBe(false)
  })
})

describe('the site search’s order', () => {
  let payload: Payload
  let stop: () => Promise<void>
  // Outside Next.js there are no pages to refresh
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('site-search-ranking'))

    const { id: speaker } = await payload.create({
      collection: 'speakers',
      data: { name: 'Pat Example', slug: 'pat-example' },
      context,
    })
    const { id: series } = await payload.create({
      collection: 'series',
      data: { title: 'Light, Love, and Grace', slug: 'light-love-and-grace' },
      context,
    })
    const sermon = (
      data: Pick<Sermon, 'title' | 'date' | 'passages' | 'description'> & { series?: number },
      draft = false,
    ) =>
      payload.create({
        collection: 'sermons',
        data: {
          ...data,
          speaker,
          service: 'morning',
          slug: sermonSlug(data.date, data.title),
          _status: draft ? 'draft' : 'published',
        },
        draft,
        context,
      })

    // More of the newest sermons than the search shows, found only through their series' name and
    // their description
    for (let part = 1; part <= SEARCH_SERMON_LIMIT + 1; part++) {
      await sermon({
        title: `Part ${part}`,
        date: `2025-0${part}-05T16:00:00.000Z`,
        description: 'On God’s faithfulness',
        series,
        // Ephesians has six chapters, which the sermon form checks
        passages: [{ book: 'Eph', startChapter: ((part - 1) % 6) + 1 }],
      })
    }
    // Among the newest, and found through its title as well as the series' descriptions
    await sermon({
      title: 'Faithful in Little',
      date: '2025-03-20T16:00:00.000Z',
      passages: [{ book: 'Luke', startChapter: 16 }],
    })
    // Older sermons with the words in their titles
    await sermon({
      title: 'Saved by Grace',
      date: '2023-05-07T15:00:00.000Z',
      passages: [{ book: 'Eph', startChapter: 2 }],
    })
    await sermon({
      title: 'Grace Upon Grace',
      date: '2022-05-01T15:00:00.000Z',
      passages: [{ book: 'John', startChapter: 1 }],
    })
    await sermon({
      title: 'God’s Promises',
      date: '2021-05-02T15:00:00.000Z',
      passages: [{ book: '2Cor', startChapter: 1 }],
    })
    // A few that all fit: one titled, two newer ones found by their descriptions
    await sermon({
      title: 'A Living Hope',
      date: '2020-05-03T15:00:00.000Z',
      passages: [{ book: '1Pet', startChapter: 1 }],
    })
    await sermon({
      title: 'An Anchor for the Soul',
      date: '2024-05-05T15:00:00.000Z',
      description: 'Hope that holds',
      passages: [{ book: 'Heb', startChapter: 6 }],
    })
    await sermon({
      title: 'Waiting',
      date: '2024-06-02T15:00:00.000Z',
      description: 'Hope deferred',
      passages: [{ book: 'Prov', startChapter: 13 }],
    })
    // Found by a book's name through its title, and older than a sermon on that book
    await sermon({
      title: 'Lessons from Hebrews',
      date: '2019-05-05T15:00:00.000Z',
      passages: [{ book: 'Ps', startChapter: 1 }],
    })
    // Newest of all, but not published
    await sermon(
      {
        title: 'Grace in Secret',
        date: '2025-09-07T15:00:00.000Z',
        passages: [{ book: 'Matt', startChapter: 6 }],
      },
      true,
    )
  })

  afterAll(async () => {
    await stop?.()
  })

  const titles = (found: Awaited<ReturnType<typeof searchSermons>>) =>
    found?.sermons.docs.map((doc) => doc.title)
  // The newest of the parts, newest first: newest(3) is "Part 7", "Part 6", "Part 5" when the
  // search shows 6
  const newest = (count: number) =>
    Array.from({ length: count }, (_, i) => `Part ${SEARCH_SERMON_LIMIT + 1 - i}`)

  it('puts older sermons with the words in their titles before newer ones without', async () => {
    const found = await searchSermons(payload, 'grace')
    expect(titles(found)).toEqual([
      'Saved by Grace',
      'Grace Upon Grace',
      ...newest(SEARCH_SERMON_LIMIT - 2),
    ])
    // Still counted as the sermon list counts them, for "See all"
    expect(found?.sermons).toMatchObject({ totalDocs: SEARCH_SERMON_LIMIT + 3, page: 1 })
  })

  it('finds a title with a curly apostrophe from a straight one', async () => {
    const found = await searchSermons(payload, "God's")
    expect(titles(found)).toEqual(['God’s Promises', ...newest(SEARCH_SERMON_LIMIT - 1)])
    expect(found?.sermons.totalDocs).toBe(SEARCH_SERMON_LIMIT + 2)
  })

  it('lists a sermon once when it has the words in its title and is among the newest', async () => {
    const found = await searchSermons(payload, 'faithful')
    expect(titles(found)).toEqual(['Faithful in Little', ...newest(SEARCH_SERMON_LIMIT - 1)])
    expect(found?.sermons.totalDocs).toBe(SEARCH_SERMON_LIMIT + 2)
  })

  it('puts them in order without asking again when every match is shown', async () => {
    const find = vi.spyOn(payload, 'find')
    try {
      const found = await searchSermons(payload, 'hope')
      expect(titles(found)).toEqual(['A Living Hope', 'Waiting', 'An Anchor for the Soul'])
      // One search of the sermons; the other read of them is for the filter choices' names
      const searches = find.mock.calls.filter(
        ([args]) => args.collection === 'sermons' && args.where,
      )
      expect(searches).toHaveLength(1)
    } finally {
      find.mockRestore()
    }
  })

  it('keeps a search for a passage or a book newest first, as the sermon list has it', async () => {
    expect(titles(await searchSermons(payload, 'Eph 2'))).toEqual(['Part 2', 'Saved by Grace'])
    expect(titles(await searchSermons(payload, 'Hebrews'))).toEqual([
      'An Anchor for the Soul',
      'Lessons from Hebrews',
    ])
  })
})
