'use client'
import { Button, useAuth, useConfig } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useRef, useState } from 'react'

import { canEdit } from '@/access/roles'
import type { User } from '@/payload-types'
import { TIME_ZONE } from '@/sermons/services'

import './index.scss'

type Mismatch = {
  id: number | string
  title: string
  date: string
  recording: string
  speakerId: string
  speaker: string
  soundsLike: string
  score: number
}

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: TIME_ZONE,
})

const baseClass = 'voice-check'

/**
 * On the dashboard: published sermons whose recording sounds like someone other than their
 * speaker, which may be a slip when the sermon was entered, each with a button for an editor who's
 * sure the speaker is right. Shows nothing when there are none, nor to anyone whose roles don't
 * edit sermons and their recordings.
 */
export function VoiceCheck() {
  const { user } = useAuth<User>()
  return canEdit(user, 'sermons') && canEdit(user, 'sermon-audio') ? <SpeakerCheck /> : null
}

function SpeakerCheck() {
  const {
    config: {
      routes: { admin: adminRoute, api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [mismatches, setMismatches] = useState<Mismatch[]>([])
  // The recording being confirmed
  const [saving, setSaving] = useState<string>()
  // Said to screen readers too; the heading takes the focus from a button that's gone
  const [status, setStatus] = useState('')
  const heading = useRef<HTMLHeadingElement>(null)

  const confirm = async ({ recording, speakerId, title }: Mismatch) => {
    setSaving(recording)
    try {
      const res = await fetch(
        formatAdminURL({ apiRoute, serverURL, path: '/sermons/voice-confirm' }),
        {
          method: 'POST',
          body: JSON.stringify({ audio: recording, speaker: speakerId }),
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        },
      )
      if (!res.ok) throw new Error(`${res.status}`)
      setMismatches((all) => all.filter((m) => m.recording !== recording))
      setStatus(`“${title}” is left out of the speaker check.`)
      heading.current?.focus()
    } catch {
      setStatus(`“${title}” couldn’t be saved; try again.`)
    }
    setSaving(undefined)
  }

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

  if (!mismatches.length && !status) return null
  return (
    <section className={baseClass}>
      <h3 className={`${baseClass}__heading`} ref={heading} tabIndex={-1}>
        Speaker check
      </h3>
      {mismatches.length > 0 && (
        <>
          <p className={`${baseClass}__help`}>
            {mismatches.length === 1
              ? 'This sermon’s recording sounds'
              : 'These sermons’ recordings sound'}{' '}
            like someone other than the speaker given. Listen, and correct the speaker if it’s
            wrong, or say it’s right if you’re sure.
          </p>
          <ul className={`${baseClass}__list`}>
            {mismatches.map((m) => (
              <li key={m.id}>
                <a href={formatAdminURL({ adminRoute, path: `/collections/sermons/${m.id}` })}>
                  {m.title}
                </a>{' '}
                ({dateFormat.format(new Date(m.date))}): given as {m.speaker}, sounds like{' '}
                {m.soundsLike}
                <Button
                  buttonStyle="pill"
                  className={`${baseClass}__confirm`}
                  disabled={saving === m.recording}
                  onClick={() => void confirm(m)}
                  size="small"
                >
                  The speaker is right
                </Button>
              </li>
            ))}
          </ul>
        </>
      )}
      <p className={`${baseClass}__status`} role="status">
        {status}
      </p>
    </section>
  )
}
