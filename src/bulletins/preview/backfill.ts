// The job that makes the previews still missing: every bulletin's, the first time it runs, then
// any whose making failed or was cut off. Each call to the jobs endpoint runs it.
import type { Payload, TaskConfig } from 'payload'

import { clearStuckJobs } from '../snapshot'
import { makeBulletinPreview } from './make'

/**
 * When Payload queues the job: every 5 minutes, which is each call to the jobs endpoint (the Logic
 * App's). A run with nothing to do costs one small query.
 */
export const PREVIEWS_CRON = '*/5 * * * *'

/** The most previews one run makes: 32 bulletins take 7 runs, about 35 minutes */
export const PREVIEWS_PER_RUN = 5

// The Logic App waits up to 2 minutes for the jobs endpoint, and counts a longer call as a
// failure (and two as the site being down): no new preview is started after this long, and
// drawing one is stopped after 30 seconds (DRAW_LIMITS), so a run ends well within that
const RUN_BUDGET_MS = 45_000

/** What one run did: how many previews it made, and how many failed (tried again later) */
export type BackfillResult = { made: number; failed: number }

/**
 * Makes the previews of up to PREVIEWS_PER_RUN bulletins that need one, newest Sunday first:
 * those with none, or whose PDF changed since theirs was made, leaving any whose last try failed
 * until its time to try again.
 */
export async function backfillPreviews(
  payload: Payload,
  now: Date = new Date(),
): Promise<BackfillResult> {
  const { docs } = await payload.find({
    collection: 'bulletins',
    where: {
      and: [
        { filename: { exists: true } },
        { or: [{ previewDue: { equals: true } }, { preview: { exists: false } }] },
        {
          or: [
            { previewRetryAt: { exists: false } },
            { previewRetryAt: { less_than_equal: now.toISOString() } },
          ],
        },
      ],
    },
    sort: '-sunday',
    depth: 0,
    limit: PREVIEWS_PER_RUN,
    pagination: false,
    select: { sunday: true },
  })
  const result: BackfillResult = { made: 0, failed: 0 }
  const started = Date.now()
  for (const { id } of docs) {
    if (Date.now() - started > RUN_BUDGET_MS) break
    const outcome = await makeBulletinPreview(payload, id)
    if (outcome === 'made') result.made++
    if (outcome === 'failed') result.failed++
  }
  return result
}

/**
 * The Payload job. Like the Sunday snapshot, each call to /api/payload-jobs/run queues it by its
 * cron (when none is waiting already) and runs it once its time comes.
 */
export const bulletinPreviewsTask: TaskConfig<'bulletinPreviews'> = {
  slug: 'bulletinPreviews',
  label: 'Bulletin previews',
  schedule: [
    {
      cron: PREVIEWS_CRON,
      queue: 'default',
      hooks: { beforeSchedule: clearStuckJobs('bulletinPreviews') },
    },
  ],
  outputSchema: [
    { name: 'made', type: 'number' },
    { name: 'failed', type: 'number' },
  ],
  // A failure is noted on its bulletin and tried again by a later run
  retries: 0,
  handler: async ({ req }) => ({ output: await backfillPreviews(req.payload) }),
}
