'use client'
import { useConfig } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import './index.scss'

type Mismatch = {
  id: number | string
  title: string
  date: string
  speaker: string
  soundsLike: string
  score: number
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: 'America/Detroit',
})

const baseClass = 'voice-check'

/**
 * On the dashboard: published sermons whose recording sounds like someone other than their
 * speaker, which may be a slip when the sermon was entered. Shows nothing when there are none.
 */
export function VoiceCheck() {
  const {
    config: {
      routes: { admin: adminRoute, api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [mismatches, setMismatches] = useState<Mismatch[]>([])

  useEffect(() => {
    const controller = new AbortController()
    ;(async () => {
      try {
        const res = await fetch(
          formatAdminURL({ apiRoute, serverURL, path: '/sermons/voice-check' }),
          {
            credentials: 'include',
            signal: controller.signal,
          },
        )
        if (res.ok) setMismatches(((await res.json()) as { mismatches: Mismatch[] }).mismatches)
      } catch {
        // Only a hint
      }
    })()
    return () => controller.abort()
  }, [apiRoute, serverURL])

  if (!mismatches.length) return null
  return (
    <section className={baseClass}>
      <h3 className={`${baseClass}__heading`}>Speaker check</h3>
      <p className={`${baseClass}__help`}>
        {mismatches.length === 1
          ? 'This sermon’s recording sounds'
          : 'These sermons’ recordings sound'}{' '}
        like someone other than the speaker given. Listen, and correct the speaker if it’s wrong.
      </p>
      <ul className={`${baseClass}__list`}>
        {mismatches.map((m) => (
          <li key={m.id}>
            <a href={formatAdminURL({ adminRoute, path: `/collections/sermons/${m.id}` })}>
              {m.title}
            </a>{' '}
            ({dateFormat.format(new Date(m.date))}): given as {m.speaker}, sounds like{' '}
            {m.soundsLike}
          </li>
        ))}
      </ul>
    </section>
  )
}
