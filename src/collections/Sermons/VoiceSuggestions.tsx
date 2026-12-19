'use client'
import { Button, useConfig, useDocumentInfo, useField, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import { TIME_ZONE } from '@/sermons/services'

import './VoiceSuggestions.scss'

type Strength = 'strong' | 'possible'
/** An editor's word that the recording is by this speaker although it sounds like someone else */
type Confirmed = { speaker: string; by: string; at: string | null }
type Heard = {
  status: 'heard'
  suggestions: { speaker: string; name: string; score: number; strength: Strength }[]
  closeCall: boolean
  scores: Record<string, { score: number; strength: Strength | null }>
  confirmed: Confirmed | null
}
type Answer = Heard | { status: 'unheard'; reason?: string } | { status: 'none' }

const baseClass = 'voice-suggestions'
const LABEL: Record<Strength, string> = { strong: 'strong match', possible: 'possible match' }

const dateFormat = new Intl.DateTimeFormat('en-US', {
  month: 'short',
  day: 'numeric',
  year: 'numeric',
  timeZone: TIME_ZONE,
})

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value == null
      ? ''
      : String(value)

/**
 * The note under a sermon's speaker: who its recording sounds like, every strong or possible match
 * with a button to use it, and a warning when the chosen speaker doesn't sound like the recording,
 * which an editor who's sure can answer with The speaker is right (and take back with Undo).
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
  const { hasSavePermission, savedDocumentData } = useDocumentInfo()
  // Someone who may only read the sermon (a Reviewer) sees the note without its buttons
  const canChange = hasSavePermission !== false
  // A save with another speaker takes a confirmation back (forgetSpeakerConfirmation), so the
  // note asks again after each save
  const savedAt = savedDocumentData?.updatedAt as string | undefined
  // The answer about the recording it was for; until the current one's comes, it's being heard
  const [result, setResult] = useState<{ audio: string; answer: Answer | 'failed' }>()
  // What an editor said here since the last answer, about the recording it was for
  const [said, setSaid] = useState<{ audio: string; confirmed: Confirmed | null }>()
  // Saying so, for the speaker it was about
  const [saving, setSaving] = useState<{ speaker: string; state: 'saving' | 'failed' }>()

  const confirm = async (speakerId: string | null) => {
    setSaving({ speaker, state: 'saving' })
    try {
      const res = await fetch(
        formatAdminURL({ apiRoute, serverURL, path: '/sermons/voice-confirm' }),
        {
          method: 'POST',
          body: JSON.stringify({ audio, speaker: speakerId }),
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        },
      )
      if (!res.ok) throw new Error(`${res.status}`)
      const { confirmed } = (await res.json()) as { confirmed: Confirmed | null }
      setSaid({ audio, confirmed })
      setSaving(undefined)
    } catch {
      setSaving({ speaker, state: 'failed' })
    }
  }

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
        // The fresh answer has the confirmation as it now stands
        setSaid(undefined)
      } catch {
        // Overtaken by another recording, or offline: the note is only a hint
        if (!controller.signal.aborted) setResult({ audio, answer: 'failed' })
      }
    })()
    return () => controller.abort()
  }, [apiRoute, audio, serverURL, savedAt])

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
  const confirmed = said?.audio === audio ? said.confirmed : answer.confirmed
  // Only for the speaker it was said about: another one chosen gets the warning again
  const settled = doubt && confirmed?.speaker === speaker ? confirmed : undefined
  const warn = doubt && !settled
  const busy = saving?.speaker === speaker && saving.state === 'saving'
  const failed = saving?.speaker === speaker && saving.state === 'failed'
  return (
    <div className={`${baseClass}${warn ? ` ${baseClass}--doubt` : ''}`} role="status">
      {suggestions.length === 0 ? (
        <p className={`${baseClass}__line`}>
          The recording doesn’t sound like anyone with other sermons here: maybe a new speaker.
        </p>
      ) : (
        <>
          <p className={`${baseClass}__line`}>
            {settled
              ? `${settled.by} confirmed the speaker${
                  settled.at ? ` on ${dateFormat.format(new Date(settled.at))}` : ''
                }, though the recording sounds like:`
              : doubt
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
                  canChange && (
                    <Button
                      buttonStyle="pill"
                      className={`${baseClass}__use`}
                      // Numbers on SQLite and PostgreSQL, ObjectId strings on MongoDB
                      onClick={() =>
                        setSpeaker(/^\d+$/.test(s.speaker) ? Number(s.speaker) : s.speaker)
                      }
                      size="small"
                    >
                      Use
                    </Button>
                  )
                )}
              </li>
            ))}
          </ul>
          {closeCall && (
            <p className={`${baseClass}__help`}>
              The first two are close: listen to it to be sure.
            </p>
          )}
          {doubt && canChange && (
            <p className={`${baseClass}__help ${baseClass}__confirm`}>
              {settled ? (
                <>
                  The speaker check leaves it be.
                  <Button
                    buttonStyle="pill"
                    className={`${baseClass}__use`}
                    disabled={busy}
                    onClick={() => void confirm(null)}
                    size="small"
                  >
                    Undo
                  </Button>
                </>
              ) : (
                <>
                  Sure the speaker is right?
                  <Button
                    buttonStyle="pill"
                    className={`${baseClass}__use`}
                    disabled={busy}
                    onClick={() => void confirm(speaker)}
                    size="small"
                  >
                    The speaker is right
                  </Button>
                </>
              )}
              {failed && ' That couldn’t be saved; try again.'}
            </p>
          )}
        </>
      )}
    </div>
  )
}
