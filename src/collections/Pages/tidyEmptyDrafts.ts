// The job that clears out the empty drafts left by opening Pages > Create New: the admin saves a
// draft at once, and one that's then abandoned stays in the list as <No Title>
import type { Payload, TaskConfig } from 'payload'

import { SKIP_ACTIVITY } from '@/activity/context'
import { clearStuckJobs } from '@/bulletins/snapshot'
import type { Page } from '@/payload-types'

/** Once a day, at 8:17 UTC (3:17 AM in winter, 4:17 AM in summer, in Coloma), when nobody is likely to be editing */
export const TIDY_EMPTY_DRAFTS_CRON = '17 8 * * *'

/** How old an untouched draft has to be before it goes */
export const EMPTY_DRAFT_AGE_MS = 24 * 60 * 60 * 1000

/** Most that one run deletes, so a run stays short */
const MAX_PER_RUN = 200

export type TidyResult = { deleted: number }

/**
 * Whether a page is still as Create New made it: no title, and only the Page heading section it
 * starts with, with nothing in it. Deleting is for good, so anything someone put there keeps it.
 */
function isEmpty({ title, layout, meta }: Pick<Page, 'title' | 'layout' | 'meta'>): boolean {
  if (title?.trim() || meta?.description || meta?.image) return false
  const [first, ...others] = layout ?? []
  if (others.length) return false
  if (!first) return true
  return first.blockType === 'pageHeading' && !first.heading && !first.intro && !first.photo
}

/**
 * Deletes the Pages that were never published, are still empty, and haven't changed for over a
 * day. Anything with a published version at any time, a title or other content, or a change within
 * the day stays. The deletions leave no Activity entry: they're housekeeping, and the log would
 * fill with them.
 */
export async function tidyEmptyPageDrafts(
  payload: Payload,
  now: Date = new Date(),
): Promise<TidyResult> {
  const cutoff = new Date(now.getTime() - EMPTY_DRAFT_AGE_MS).toISOString()
  const { docs } = await payload.find({
    collection: 'pages',
    // The latest draft. The page's own row still looks as it did when Create New made it: saving a
    // draft, by hand or by autosave, changes only the page's versions.
    draft: true,
    overrideAccess: true,
    depth: 0,
    limit: MAX_PER_RUN,
    pagination: false,
    select: { title: true, layout: true, meta: true, _status: true, updatedAt: true },
    where: {
      and: [
        { _status: { not_equals: 'published' } },
        { updatedAt: { less_than: cutoff } },
        { or: [{ title: { exists: false } }, { title: { equals: '' } }] },
      ],
    },
  })

  let deleted = 0
  for (const page of docs) {
    // Re-check what the query found, in case it was loose
    if (page._status === 'published' || !isEmpty(page)) continue
    if (Date.parse(page.updatedAt) >= now.getTime() - EMPTY_DRAFT_AGE_MS) continue

    // A page that was published once and then unpublished still has a published version
    const published = await payload.countVersions({
      collection: 'pages',
      overrideAccess: true,
      where: {
        and: [{ parent: { equals: page.id } }, { 'version._status': { equals: 'published' } }],
      },
    })
    if (published.totalDocs > 0) continue

    await payload.delete({
      collection: 'pages',
      id: page.id,
      overrideAccess: true,
      context: { [SKIP_ACTIVITY]: true },
    })
    deleted++
  }
  if (deleted > 0) {
    payload.logger.info(`Deleted ${deleted} empty Pages draft${deleted === 1 ? '' : 's'}.`)
  }
  return { deleted }
}

/**
 * The Payload job. Like the other scheduled jobs, each call to /api/payload-jobs/run queues it by
 * its cron (when none is waiting already) and runs it once its time comes.
 */
export const tidyEmptyPageDraftsTask: TaskConfig<'tidyEmptyPageDrafts'> = {
  slug: 'tidyEmptyPageDrafts',
  label: 'Empty Pages drafts',
  schedule: [
    {
      cron: TIDY_EMPTY_DRAFTS_CRON,
      queue: 'default',
      hooks: { beforeSchedule: clearStuckJobs('tidyEmptyPageDrafts') },
    },
  ],
  outputSchema: [{ name: 'deleted', type: 'number' }],
  retries: 0,
  handler: async ({ req }) => ({ output: await tidyEmptyPageDrafts(req.payload) }),
}
