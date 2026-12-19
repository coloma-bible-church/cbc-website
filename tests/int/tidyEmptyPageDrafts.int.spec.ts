// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { tidyEmptyPageDrafts } from '@/collections/Pages/tidyEmptyDrafts'
import { startTestPayload } from '../helpers/testPayload'

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('tidy-empty-page-drafts'))
})

afterAll(async () => {
  await stop?.()
})

const DAY = 24 * 60 * 60 * 1000

/** Makes a draft, then backdates it, since Payload sets updatedAt itself */
async function draft(title: string | undefined, ageMs: number): Promise<number | string> {
  const page = await payload.create({
    collection: 'pages',
    draft: true,
    overrideAccess: true,
    data: { title: title as string },
  })
  const when = new Date(Date.now() - ageMs).toISOString()
  await payload.db.updateOne({
    collection: 'pages',
    id: page.id,
    data: { updatedAt: when },
    returning: false,
  })
  return page.id
}

const exists = async (id: number | string) =>
  (
    await payload.find({
      collection: 'pages',
      where: { id: { equals: id } },
      draft: false,
      overrideAccess: true,
    })
  ).totalDocs > 0

describe('tidying empty Pages drafts', () => {
  it('deletes an old untitled draft, leaves no activity entry, and keeps everything else', async () => {
    const oldEmpty = await draft(undefined, 2 * DAY)
    const recentEmpty = await draft(undefined, DAY / 2)
    const titledOld = await draft('Missions', 3 * DAY)
    const activityBefore = (await payload.count({ collection: 'activity' })).totalDocs

    // Published once, then unpublished and emptied: it has a published version, so it stays
    const wasPublished = await payload.create({
      collection: 'pages',
      overrideAccess: true,
      data: {
        title: 'Old news',
        _status: 'published',
        layout: [{ blockType: 'pageHeading' }],
      } as never,
    })
    await payload.update({
      collection: 'pages',
      id: wasPublished.id,
      draft: true,
      overrideAccess: true,
      data: { title: '' },
    })
    await payload.db.updateOne({
      collection: 'pages',
      id: wasPublished.id,
      data: { updatedAt: new Date(Date.now() - 5 * DAY).toISOString() },
      returning: false,
    })
    const activityMid = (await payload.count({ collection: 'activity' })).totalDocs

    const result = await tidyEmptyPageDrafts(payload)

    expect(result.deleted).toBe(1)
    expect(await exists(oldEmpty)).toBe(false)
    expect(await exists(recentEmpty)).toBe(true)
    expect(await exists(titledOld)).toBe(true)
    expect(await exists(wasPublished.id)).toBe(true)
    // The deletion added nothing to the log
    expect((await payload.count({ collection: 'activity' })).totalDocs).toBe(activityMid)
    expect(activityMid).toBeGreaterThanOrEqual(activityBefore)
  })

  it('finds nothing to do a second time', async () => {
    await expect(tidyEmptyPageDrafts(payload)).resolves.toEqual({ deleted: 0 })
  })
})
