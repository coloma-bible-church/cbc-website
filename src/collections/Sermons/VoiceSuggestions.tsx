'use client'
import { Button, useConfig, useField, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import './VoiceSuggestions.scss'

type Strength = 'strong' | 'possible'
type Heard = {
  status: 'heard'
  suggestions: { speaker: string; name: string; score: number; strength: Strength }[]
  closeCall: boolean
  scores: Record<string, { score: number; strength: Strength | null }>
}
type Answer = Heard | { status: 'unheard'; reason?: string } | { status: 'none' }

const baseClass = 'voice-suggestions'
const LABEL: Record<Strength, string> = { strong: 'strong match', possible: 'possible match' }

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/**
 * The note under a sermon's speaker: who its recording sounds like, every strong or possible match
 * with a button to use it, and a warning when the chosen speaker doesn't sound like the recording.
 * The first look at a recording listens to it, which takes a few seconds; later ones are quick.
 */
export function VoiceSuggestions() {
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const audio = idOf(useFormFields(([fields]) => fields.audio?.value))
  const { value: speakerValue, setValue: setSpeaker } = useField<string | number | null>({
    path: 'speaker',
  })
  const speaker = idOf(speakerValue)
  // The answer about the recording it was for; until the current one's comes, it's being heard
  const [result, setResult] = useState<{ audio: string; answer: Answer | 'failed' }>()

  useEffect(() => {
    if (!audio) return
    const controller = new AbortController()
    ;(async () => {
      try {
        const res = await fetch(
          formatAdminURL({ apiRoute, serverURL, path: '/sermons/voice-matches' }),
          {
            method: 'POST',
            body: JSON.stringify({ audio }),
            credentials: 'include',
            headers: { 'Content-Type': 'application/json' },
            signal: controller.signal,
          },
        )
        setResult({ audio, answer: res.ok ? ((await res.json()) as Answer) : 'failed' })
      } catch {
        // Overtaken by another recording, or offline: the note is only a hint
        if (!controller.signal.aborted) setResult({ audio, answer: 'failed' })
      }
    })()
    return () => controller.abort()
  }, [apiRoute, audio, serverURL])

  if (!audio) return null
  const answer = result?.audio === audio ? result.answer : 'listening'
  if (answer === 'listening') {
    return (
      <div className={baseClass} role="status">
        Listening to the recording to suggest who preached…
      </div>
    )
  }
  if (answer === 'failed' || typeof answer !== 'object' || answer.status === 'none') return null
  if (answer.status === 'unheard') {
    return (
      <div className={baseClass} role="status">
        No speaker suggestion: {answer.reason ?? 'the recording couldn’t be listened to'}.
      </div>
    )
  }

  const { suggestions, closeCall, scores } = answer
  const chosen = speaker ? scores[speaker] : undefined
  const otherStrong = suggestions.find((s) => s.speaker !== speaker && s.strength === 'strong')
  const doubt = speaker && chosen?.strength == null && otherStrong
  return (
    <div className={`${baseClass}${doubt ? ` ${baseClass}--doubt` : ''}`} role="status">
      {suggestions.length === 0 ? (
        <p className={`${baseClass}__line`}>
          The recording doesn’t sound like anyone with other sermons here: maybe a new speaker.
        </p>
      ) : (
        <>
          <p className={`${baseClass}__line`}>
            {doubt
              ? 'This recording doesn’t sound like the speaker chosen. It sounds like:'
              : 'The recording sounds like:'}
          </p>
          <ul className={`${baseClass}__list`}>
            {suggestions.map((s) => (
              <li key={s.speaker}>
                <span className={`${baseClass}__name`}>{s.name}</span> ({LABEL[s.strength]})
                {s.speaker === speaker ? (
                  <span className={`${baseClass}__chosen`}> — chosen</span>
                ) : (
                  <Button
                    buttonStyle="pill"
                    className={`${baseClass}__use`}
                    // Numbers on SQLite, ObjectId strings on MongoDB
                    onClick={() =>
                      setSpeaker(/^\d+$/.test(s.speaker) ? Number(s.speaker) : s.speaker)
                    }
                    size="small"
                  >
                    Use
                  </Button>
                )}
              </li>
            ))}
          </ul>
          {closeCall && (
            <p className={`${baseClass}__help`}>
              The first two are close: listen to it to be sure.
            </p>
          )}
        </>
      )}
    </div>
  )
}
