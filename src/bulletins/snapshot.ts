import type { Payload, TaskConfig } from 'payload'

import { bulletinConfigured } from '@/google/config'
import { exportBulletinPdf } from '@/google/drive'

import { findBulletinFor } from './find'
import { bulletinFilename, bulletinTitle, snapshotSunday, sundayValue } from './sunday'

/**
 * When Payload queues the snapshot task. Payload's scheduler reads this cron in the server's own
 * time zone, which on App Service is UTC. Sundays, every 5 minutes from 10:00 to 16:55: that
 * covers 10:30 to noon in Coloma both in winter (15:30–17:00 UTC) and in summer (14:30–16:00
 * UTC), and still would if the server's clock were set to Eastern time. The task itself checks
 * the time in Coloma, so the extra runs do nothing, without calling Google or the database.
 */
export const SNAPSHOT_CRON = '*/5 10-16 * * 0'

/** What one run of the snapshot task did */
export type SnapshotResult = 'not-time' | 'not-configured' | 'already-saved' | 'saved' | 'failed'

/**
 * Saves this Sunday's bulletin as a PDF, once: only on a Sunday from 10:30 to noon in Coloma, only
 * when Google is set up, and only when the Sunday has no bulletin yet (one uploaded by an editor
 * counts). Anything else does nothing, without calling Google. A failure is logged and tried
 * again on the next run, every 5 minutes until noon; after that, editors upload the PDF.
 */
export async function snapshotBulletin(
  payload: Payload,
  now: Date = new Date(),
): Promise<SnapshotResult> {
  const sunday = snapshotSunday(now)
  if (!sunday) return 'not-time'
  // Local development and the restore drill: nothing to do, and nothing worth logging
  if (!bulletinConfigured()) return 'not-configured'
  const title = bulletinTitle(sunday)
  if (await findBulletinFor(payload, sunday)) return 'already-saved'

  let pdf: Buffer
  try {
    pdf = await exportBulletinPdf()
  } catch (err) {
    payload.logger.error(
      `Couldn’t save the bulletin for ${title}: ${(err as Error).message}. ` +
        'The website tries again every 5 minutes until noon. Check Google access under ' +
        'Bulletins in the admin.',
    )
    return 'failed'
  }

  try {
    // On a request of its own, not the job's: that's the Logic App's call to the REST API, and
    // the collection takes a file on a REST request for an editor's upload
    const doc = await payload.create({
      collection: 'bulletins',
      data: { sunday: sundayValue(sunday), source: 'snapshot' },
      file: {
        data: pdf,
        mimetype: 'application/pdf',
        name: bulletinFilename(sunday),
        size: pdf.length,
      },
      depth: 0,
    })
    payload.logger.info({
      msg: `Saved the bulletin for ${title} from the Google Doc`,
      bulletin: doc.id,
      bytes: pdf.length,
    })
    return 'saved'
  } catch (err) {
    // An editor may have uploaded this Sunday's bulletin in the meantime: the unique date stops
    // a second one
    if (await findBulletinFor(payload, sunday).catch(() => undefined)) return 'already-saved'
    payload.logger.error({
      err,
      msg: `Couldn’t save the bulletin for ${title}. The website tries again every 5 minutes until noon.`,
    })
    return 'failed'
  }
}

type BeforeSchedule = NonNullable<
  NonNullable<NonNullable<TaskConfig['schedule']>[number]['hooks']>['beforeSchedule']
>

// A run takes seconds, or a minute at most; one still "processing" after this long was cut off
const STUCK_AFTER_MS = 30 * 60 * 1000

/**
 * Payload queues a scheduled task's next run only when none is waiting or processing. A run cut
 * off by a restart (a deploy, say) would stay "processing" for good, and the task would never be
 * queued again, so such a run is cleared away first.
 */
export const clearStuckJobs =
  (taskSlug: string): BeforeSchedule =>
  async (args) => {
    const { defaultBeforeSchedule, req } = args
    await req.payload.db.deleteMany({
      collection: 'payload-jobs',
      where: {
        and: [
          { taskSlug: { equals: taskSlug } },
          { processing: { equals: true } },
          { updatedAt: { less_than: new Date(Date.now() - STUCK_AFTER_MS).toISOString() } },
        ],
      },
      req,
    })
    return defaultBeforeSchedule(args)
  }

export const clearStuckSnapshots = clearStuckJobs('snapshotBulletin')

/**
 * The Payload job that takes the snapshot. The Logic App calls /api/payload-jobs/run every 5
 * minutes; each call queues this task by SNAPSHOT_CRON (when none is waiting already) and runs it
 * once its time comes. A run that does nothing finishes at once, and Payload deletes finished
 * jobs, so nothing piles up.
 */
export const snapshotBulletinTask: TaskConfig<'snapshotBulletin'> = {
  slug: 'snapshotBulletin',
  label: 'Sunday bulletin snapshot',
  schedule: [
    { cron: SNAPSHOT_CRON, queue: 'default', hooks: { beforeSchedule: clearStuckSnapshots } },
  ],
  // One of SnapshotResult, kept in the job's log while it runs
  outputSchema: [{ name: 'result', type: 'text' }],
  // Failures are logged and left for the next run, 5 minutes later
  retries: 0,
  handler: async ({ req }) => ({
    output: { result: await snapshotBulletin(req.payload) },
  }),
}
