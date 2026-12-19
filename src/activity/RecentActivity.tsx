import type { Payload, TypedUser } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { hasRole } from '@/access/roles'
import { TIME_ZONE } from '@/sermons/services'
import { clockFromParts } from '@/utilities/clock'
import { itemPath } from './actions'
import { fieldList } from './fieldList'
import { ACTIVITY_SLUG } from './record'

import './RecentActivity.scss'

const SHOWN = 10

const whenFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})
/** "Dec 19, 4:05 pm", with the time as the site writes one (src/utilities/clock.ts) */
const when = (date: string) => clockFromParts(whenFormat.formatToParts(new Date(date)))

const baseClass = 'recent-activity'

/**
 * On the dashboard: the latest entries in the activity log that the person looking may read, each
 * linking to its item, and a link to the whole log.
 */
export async function RecentActivity({
  payload,
  user,
}: {
  payload: Payload
  user?: TypedUser | null
}) {
  if (!hasRole(user)) return null
  let entries
  try {
    ;({ docs: entries } = await payload.find({
      collection: ACTIVITY_SLUG,
      sort: '-createdAt',
      limit: SHOWN,
      pagination: false,
      depth: 0,
      overrideAccess: false,
      user,
    }))
  } catch (err) {
    // Only a summary: the dashboard still works without it
    payload.logger.warn({ err, msg: 'Could not read the recent activity' })
    return null
  }
  const adminRoute = payload.config.routes.admin
  const { globals } = payload.config
  return (
    <section className={baseClass}>
      <h2 className={`${baseClass}__heading`}>Recent activity</h2>
      {entries.length ? (
        <ol className={`${baseClass}__list`}>
          {entries.map((entry) => {
            const path = itemPath(entry.itemType, entry.docId, globals)
            const changed = fieldList(entry.changedFields)
            return (
              <li key={entry.id}>
                <time className={`${baseClass}__when`} dateTime={entry.createdAt}>
                  {when(entry.createdAt)}
                </time>{' '}
                {path ? (
                  <a href={formatAdminURL({ adminRoute, path })}>{entry.summary}</a>
                ) : (
                  entry.summary
                )}
                {changed && <span className={`${baseClass}__fields`}> ({changed})</span>}
              </li>
            )
          })}
        </ol>
      ) : (
        <p className={`${baseClass}__empty`}>Nothing yet.</p>
      )}
      <a
        className={`${baseClass}__all`}
        href={formatAdminURL({ adminRoute, path: `/collections/${ACTIVITY_SLUG}` })}
      >
        All activity
      </a>
    </section>
  )
}
