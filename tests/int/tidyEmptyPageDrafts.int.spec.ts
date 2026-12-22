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

/** Backdates a page and its versions, since Payload sets updatedAt itself */
async function backdate(id: number | string, ageMs: number): Promise<void> {
  const when = new Date(Date.now() - ageMs).toISOString()
  await payload.db.updateOne({
    collection: 'pages',
    id,
    data: { updatedAt: when },
    returning: false,
  })
  const { docs } = await payload.findVersions({
    collection: 'pages',
    where: { parent: { equals: id } },
    overrideAccess: true,
    pagination: false,
    depth: 0,
  })
  for (const version of docs) {
    await payload.db.updateVersion({
      collection: 'pages',
      id: version.id,
      versionData: {
        ...version,
        updatedAt: when,
        version: { ...version.version, updatedAt: when },
      } as never,
    })
  }
}

/** A draft as Create New makes it, changed by later saves of the draft, then left for a while */
async function draft(
  { title, later = [] }: { title?: string; later?: { data: object; autosave?: boolean }[] },
  ageMs: number,
): Promise<number | string> {
  const page = await payload.create({
    collection: 'pages',
    draft: true,
    overrideAccess: true,
    data: { title: title as string },
  })
  for (const { data, autosave } of later) {
    await payload.update({
      collection: 'pages',
      id: page.id,
      draft: true,
      autosave,
      overrideAccess: true,
      data: data as never,
    })
  }
  await backdate(page.id, ageMs)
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
    const oldEmpty = await draft({}, 2 * DAY)
    const recentEmpty = await draft({}, DAY / 2)
    const titledOld = await draft({ title: 'Missions' }, 3 * DAY)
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
    await backdate(wasPublished.id, 5 * DAY)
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

  // The page's own row stays as Create New made it: only its versions have what was written since
  it('keeps an old draft someone wrote in, however it was saved', async () => {
    const kept = {
      'a title, saved as a draft': [{ data: { title: 'Missions' } }],
      'a title, autosaved': [{ data: { title: 'Missions' }, autosave: true }],
      'words in its heading, and no title': [
        { data: { layout: [{ blockType: 'pageHeading', heading: 'Missions' }] }, autosave: true },
      ],
      'a second section, and no title': [
        { data: { layout: [{ blockType: 'pageHeading' }, { blockType: 'text' }] } },
      ],
      'words for search engines, and no title': [
        { data: { meta: { description: 'Who we support' } } },
      ],
    }
    for (const [what, later] of Object.entries(kept)) {
      const id = await draft({ later }, 10 * DAY)
      await expect(tidyEmptyPageDrafts(payload), what).resolves.toEqual({ deleted: 0 })
      expect(await exists(id), what).toBe(true)
    }
  })

  it('finds nothing to do a second time', async () => {
    await expect(tidyEmptyPageDrafts(payload)).resolves.toEqual({ deleted: 0 })
  })
})
