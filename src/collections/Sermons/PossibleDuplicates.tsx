'use client'
import { useAllFormFields, useConfig, useDocumentInfo } from '@payloadcms/ui'
import { formatAdminURL, reduceFieldsToValues } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import type { DuplicateReason, PossibleDuplicate } from '@/sermons/duplicates'
import { TIME_ZONE } from '@/sermons/services'

import './PossibleDuplicates.scss'

// Asks once typing pauses, so editing a sermon costs a few lookups rather than one a keystroke
export const LOOKUP_DELAY_MS = 800

const REASONS: Record<DuplicateReason, string> = {
  title: 'similar title',
  'same-passage': 'same passage',
  'overlapping-passage': 'overlapping passage',
  recording: 'same recording',
  'similar-recording': 'its recording may be this one uploaded twice',
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'short',
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: TIME_ZONE,
})

const baseClass = 'possible-duplicates'

/**
 * The sermon editor's note about other sermons that may be this one entered twice, kept up to
 * date as the editor fills it in. Shows nothing when there are none; screen readers hear a count.
 */
export function PossibleDuplicates() {
  const { id } = useDocumentInfo()
  const {
    config: {
      routes: { admin: adminRoute, api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [fields] = useAllFormFields()
  const { title, date, passages, audio } = reduceFieldsToValues(fields, true)
  const query = JSON.stringify({ id, title, date, passages, audio })
  const [duplicates, setDuplicates] = useState<PossibleDuplicate[]>([])

  useEffect(() => {
    const controller = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(
          formatAdminURL({ apiRoute, serverURL, path: '/sermons/possible-duplicates' }),
          {
            method: 'POST',
            body: query,
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
          },
        )
        if (!res.ok) return
        const { duplicates } = (await res.json()) as { duplicates: PossibleDuplicate[] }
        setDuplicates(duplicates)
      } catch {
        // Overtaken by a newer lookup, or offline: the note is only a hint
      }
    }, LOOKUP_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [apiRoute, query, serverURL])

  const count = duplicates.length
  return (
    <>
      {/* Always on the page, so screen readers announce the note when it appears after typing */}
      <div className={`${baseClass}__hidden`} role="status">
        {count ? `${count} possible duplicate${count === 1 ? '' : 's'} of this sermon` : ''}
      </div>
      {count > 0 && (
        <div className={baseClass}>
          <h3 className={`${baseClass}__heading`}>Possible duplicates</h3>
          <ul className={`${baseClass}__list`}>
            {duplicates.map((sermon) => (
              <li key={sermon.id}>
                {/* In a new tab, so this sermon's unsaved changes stay */}
                <a
                  aria-label={`${sermon.title} (opens in a new tab)`}
                  href={formatAdminURL({ adminRoute, path: `/collections/sermons/${sermon.id}` })}
                  rel="noopener noreferrer"
                  target="_blank"
                >
                  {sermon.title}
                </a>
                <div className={`${baseClass}__detail`}>
                  {dateFormat.format(new Date(sermon.date))}
                  {sermon.published ? '' : ' (not published)'}:{' '}
                  {sermon.reasons.map((reason) => REASONS[reason]).join(', ')}
                </div>
              </li>
            ))}
          </ul>
          <p className={`${baseClass}__help`}>
            If one is this sermon entered twice, unpublish the extra one.
          </p>
        </div>
      )}
    </>
  )
}
