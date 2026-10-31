import type { Payload, TypedUser } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { isEditorOrAdmin } from '@/access/editors'
import { itemPath } from './actions'
import { ACTIVITY_SLUG } from './record'

import './RecentActivity.scss'

const SHOWN = 10

const when = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: 'America/Detroit',
})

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
  if (!isEditorOrAdmin(user)) return null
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
      <h3 className={`${baseClass}__heading`}>Recent activity</h3>
      {entries.length ? (
        <ol className={`${baseClass}__list`}>
          {entries.map((entry) => {
            const path = itemPath(entry.itemType, entry.docId, globals)
            const changed = entry.changedFields?.length ? entry.changedFields.join(', ') : ''
            return (
              <li key={entry.id}>
                <time className={`${baseClass}__when`} dateTime={entry.createdAt}>
                  {when.format(new Date(entry.createdAt))}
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
