// @vitest-environment node
import type { Payload } from 'payload'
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
