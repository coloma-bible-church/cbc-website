// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { findPodcastEpisodes } from '@/sermons/podcast'
import { findLatestSermon, findSermons, parseSermonQuery } from '@/sermons/queries'
import { sermonSlug } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Sunday School and Other may have several sermons a day, all timed alike. Without a second sort
// key of our own, Payload breaks the tie by createdAt, which can repeat and needn't follow the order
// they were entered in, so a page boundary between them could show one twice and another not at all.
describe('sermons with the same date', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const context = { disableRevalidate: true }
  // Four classes the same Sunday at 9:45, entered in this order, and one the week before
  const SUNDAY = '2026-03-08T13:45:00.000Z'
  const WEEK_BEFORE = '2026-03-01T14:45:00.000Z'
  const classes = ['Genesis', 'Exodus', 'Leviticus', 'Numbers']
  const newest = [...classes].reverse()
  const titles = async (params: Record<string, string>, limit: number) =>
    (await findSermons(payload, parseSermonQuery(params), {}, limit)).docs.map(({ title }) => title)

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermon-order'))
    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'Pat Teacher', slug: 'pat-teacher' },
      context,
    })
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
    const sermon = async (title: string, date: string) =>
      payload.create({
        collection: 'sermons',
        data: {
          title,
          date,
          service: 'sunday-school',
          speaker: speaker.id,
          slug: sermonSlug(date, title),
          audio: (await recording(`${title.toLowerCase()}.mp3`)).id,
          _status: 'published',
        },
        context,
      })
    await sermon('Creation', WEEK_BEFORE)
    for (const title of classes) await sermon(title, SUNDAY)
    // Give the four createdAt times the other way round, so only the id can put them in the order
    // they were entered
    const created = Date.parse('2026-03-09T00:00:00.000Z')
    for (const [i, title] of classes.entries()) {
      const { docs } = await payload.find({
        collection: 'sermons',
        where: { title: { equals: title } },
      })
      await payload.db.updateOne({
        collection: 'sermons',
        id: docs[0].id,
        data: { createdAt: new Date(created - i * 1000).toISOString() },
      })
    }
  })

  afterAll(async () => {
    await stop?.()
  })

  it('lists them newest first by when they were entered, the same way on every page', async () => {
    expect(await titles({}, 10)).toEqual([...newest, 'Creation'])
    // Two at a time, so a page boundary falls between them
    expect([
      ...(await titles({}, 2)),
      ...(await titles({ page: '2' }, 2)),
      ...(await titles({ page: '3' }, 2)),
    ]).toEqual([...newest, 'Creation'])
  })

  it('lists them the other way round oldest first', async () => {
    expect(await titles({ sort: 'oldest' }, 10)).toEqual(['Creation', ...classes])
    expect([
      ...(await titles({ sort: 'oldest' }, 2)),
      ...(await titles({ sort: 'oldest', page: '2' }, 2)),
      ...(await titles({ sort: 'oldest', page: '3' }, 2)),
    ]).toEqual(['Creation', ...classes])
  })

  it('takes the same one as the latest sermon each time: the first the list shows', async () => {
    for (let i = 0; i < 3; i++) {
      expect(await findLatestSermon(payload)).toMatchObject({ title: 'Numbers' })
    }
  })

  it('pages the podcast feed in the same order', async () => {
    const page = async (n: number) =>
      (await findPodcastEpisodes(payload, { page: n, limit: 2 })).episodes.map(({ title }) => title)
    expect([...(await page(1)), ...(await page(2)), ...(await page(3))]).toEqual([
      ...newest,
      'Creation',
    ])
  })

  it('prebuilds the newest sermon pages in the same order, so a tie at the cut-off is decided alike', async () => {
    const { generateStaticParams } = await import('@/app/(frontend)/sermons/[slug]/page')
    expect(await generateStaticParams()).toEqual(
      [
        ...newest.map((title) => sermonSlug(SUNDAY, title)),
        sermonSlug(WEEK_BEFORE, 'Creation'),
      ].map((slug) => ({ slug })),
    )
  })
})
