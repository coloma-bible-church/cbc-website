// @vitest-environment node
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'

import { startTestPayload } from '../helpers/testPayload'

let payload: Payload
let stop: () => Promise<void>
// Outside Next.js there are no pages to refresh
const WRITE = { context: { disableRevalidate: true } }

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('capPublicReads'))
  // More sermons than a capped read returns by default, each in a series of its own
  for (let i = 1; i <= 14; i++) {
    const series = await payload.create({
      collection: 'series',
      data: { title: `Series ${i}`, slug: `series-${i}` },
      ...WRITE,
    })
    await payload.create({
      collection: 'sermons',
      data: {
        title: `Sermon ${i}`,
        slug: `sermon-${i}`,
        date: new Date(Date.UTC(2026, 0, i, 16)).toISOString(),
        series: series.id,
        _status: 'published',
      },
      ...WRITE,
    })
  }
})

afterAll(async () => {
  await stop?.()
})

// An anonymous request to the REST API, as Payload's endpoints make it. A new one each time:
// Payload keeps the documents it looked up on the request, which would hide a capped lookup.
const anonymousREST = () => ({ overrideAccess: false, req: { payloadAPI: 'REST' as const } })

describe('capPublicReads', () => {
  it('caps how much an anonymous REST read returns', async () => {
    const all = await payload.find({
      collection: 'sermons',
      limit: 0,
      depth: 3,
      ...anonymousREST(),
    })
    expect(all.docs).toHaveLength(10)
    expect(all.totalDocs).toBe(14)
    const many = await payload.find({ collection: 'sermons', limit: 500, ...anonymousREST() })
    expect(many.docs).toHaveLength(14)
    expect(many.limit).toBe(50)
  })

  it('gives a limit that isn’t a whole number above 0 the default', async () => {
    // Payload reads a negative limit as no limit at all
    const negative = await payload.find({ collection: 'sermons', limit: -1, ...anonymousREST() })
    expect(negative.limit).toBe(10)
    expect(negative.docs).toHaveLength(10)
    // The database turns down a fractional limit, a server error
    const fraction = await payload.find({ collection: 'sermons', limit: 1.5, ...anonymousREST() })
    expect(fraction.limit).toBe(10)
    expect(fraction.docs).toHaveLength(10)
  })

  it('starts at the first page when the page isn’t a whole number it can use', async () => {
    // PostgreSQL turns down the negative offset a negative page makes (SQLite treats it as 0),
    // and the one 1e20 makes is too big for it
    for (const page of [-1, 0, 1.5, 1e20]) {
      const result = await payload.find({
        collection: 'sermons',
        page,
        limit: 1,
        sort: 'date',
        ...anonymousREST(),
      })
      expect(result.page).toBe(1)
      expect(result.docs.map((doc) => doc.title)).toEqual(['Sermon 1'])
    }
  })

  it('reads a depth that isn’t a whole number as 0', async () => {
    for (const depth of [-1, 1.5]) {
      const { docs } = await payload.find({
        collection: 'sermons',
        depth,
        limit: 1,
        ...anonymousREST(),
      })
      expect(typeof docs[0].series).not.toBe('object')
    }
  })

  it.each([
    ['limit=-1&depth=1', 10],
    ['limit=1.5', 10],
    ['page=-1&limit=1', 1],
    // Payload passes on a limit that isn't a number as it is (text, or a list when it's repeated),
    // which the database reads as no limit at all
    ['limit=all', 10],
    ['limit=1&limit=2', 10],
  ])('answers /api/sermons?%s with the first page', async (query, length) => {
    const res = await handleEndpoints({
      config: payload.config,
      request: new Request(`http://localhost/api/sermons?${query}`),
    })
    expect(res.status).toBe(200)
    const { docs, page } = await res.json()
    expect(page).toBe(1)
    expect(docs).toHaveLength(length)
  })

  it('fills in every relationship of a capped read', async () => {
    const { docs } = await payload.find({
      collection: 'sermons',
      limit: 50,
      depth: 1,
      ...anonymousREST(),
    })
    expect(docs).toHaveLength(14)
    // Payload looks the series up in one batch, which the cap used to cut to 10
    expect(docs.filter((doc) => typeof doc.series === 'object')).toHaveLength(14)
  })

  it('leaves the site’s own reads alone', async () => {
    const { docs } = await payload.find({ collection: 'sermons', limit: 0, depth: 0 })
    expect(docs).toHaveLength(14)
  })
})
