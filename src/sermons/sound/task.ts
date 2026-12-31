// The job that cleans up recordings, one each time the timer calls. A save that asks for a copy gets
// it from the editor's browser or the server without this (./hooks); the timer takes up what a
// restart cut short, tries again what failed, and gets to the next in line.
import type { TaskConfig } from 'payload'

import { clearStuckJobs } from '@/bulletins/snapshot'
import { afterResponse } from '@/utilities/afterResponse'

import { cleanUpNext } from './cleanUp'

/** When Payload queues it: every 5 minutes, which is each call to the jobs endpoint (the Logic App's) */
export const CLEAN_UP_CRON = '*/5 * * * *'

/**
 * The Payload job. Like the other scheduled jobs, each call to /api/payload-jobs/run queues it by
 * its cron (when none is waiting already) and runs it once its time comes. It only starts the work,
 * which goes on after the call has been answered: a long sermon takes longer than App Service lets
 * a request last, and the Logic App would take a slow answer for the site being down.
 */
export const cleanUpRecordingTask: TaskConfig<'cleanUpRecording'> = {
  slug: 'cleanUpRecording',
  label: 'Recording clean-up',
  schedule: [
    {
      cron: CLEAN_UP_CRON,
      queue: 'default',
      hooks: { beforeSchedule: clearStuckJobs('cleanUpRecording') },
    },
  ],
  // A failure is noted on its recording, and tried again by a later call
  retries: 0,
  handler: async ({ req: { payload } }) => {
    afterResponse(() => cleanUpNext(payload))
    return { output: {} }
  },
}
