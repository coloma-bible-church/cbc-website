'use client'
import { Button, useConfig } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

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
  timeZone: 'America/Detroit',
})

const baseClass = 'voice-check'

/**
 * On the dashboard: published sermons whose recording sounds like someone other than their
 * speaker, which may be a slip when the sermon was entered, each with a button for an editor who's
 * sure the speaker is right. Shows nothing when there are none.
 */
export function VoiceCheck() {
  const {
    config: {
      routes: { admin: adminRoute, api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [mismatches, setMismatches] = useState<Mismatch[]>([])
  // The recording being confirmed, or one that couldn't be
  const [saving, setSaving] = useState<{ recording: string; failed?: true }>()

  const confirm = async ({ recording, speakerId }: Mismatch) => {
    setSaving({ recording })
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
      setSaving(undefined)
    } catch {
      setSaving({ recording, failed: true })
    }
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

  if (!mismatches.length) return null
  return (
    <section className={baseClass}>
      <h3 className={`${baseClass}__heading`}>Speaker check</h3>
      <p className={`${baseClass}__help`}>
        {mismatches.length === 1
          ? 'This sermon’s recording sounds'
          : 'These sermons’ recordings sound'}{' '}
        like someone other than the speaker given. Listen, and correct the speaker if it’s wrong, or
        say it’s right if you’re sure.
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
              disabled={saving?.recording === m.recording && !saving.failed}
              onClick={() => void confirm(m)}
              size="small"
            >
              The speaker is right
            </Button>
            {saving?.recording === m.recording && saving.failed && (
              <span> That couldn’t be saved; try again.</span>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
