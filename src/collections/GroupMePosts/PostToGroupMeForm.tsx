'use client'
import { Banner, Button, ConfirmationModal, Gutter, useConfig, useModal } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import React, { useId, useMemo, useState } from 'react'

import { checkAnnouncement, MAX_LENGTH, MESSAGE_LIMIT } from '@/groupme/split'

import './PostToGroupMeForm.scss'

export const CONFIRM_MODAL = 'confirm-groupme-post'

const baseClass = 'groupme-post'

const count = (n: number, word: string) =>
  `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

type Outcome = { ok: boolean; message: string }

/**
 * Where an editor writes an announcement for the church's GroupMe group, sees the messages it
 * will go out as, and posts it once they've confirmed. The website posts it; the browser never
 * learns the bot's id.
 */
export function PostToGroupMeForm({ configured }: { configured: boolean }) {
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const { openModal } = useModal()
  const router = useRouter()
  const id = useId()
  const [text, setText] = useState('')
  const [outcome, setOutcome] = useState<Outcome>()
  const { parts, error } = useMemo(() => checkAnnouncement(text), [text])
  const written = text.trim() !== ''

  const post = async () => {
    setOutcome(undefined)
    try {
      const res = await fetch(
        formatAdminURL({ apiRoute, serverURL, path: '/groupme-posts/post' }),
        {
          method: 'POST',
          body: JSON.stringify({ text }),
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
        },
      )
      const body = await res.json().catch(() => ({}))
      // The endpoint's own answers have a message, Payload's errors (e.g. signed out) a list
      const message: string =
        body.message ?? body.errors?.[0]?.message ?? `Posting failed (HTTP ${res.status}).`
      setOutcome({ ok: res.ok, message })
      if (res.ok) setText('')
    } catch {
      setOutcome({
        ok: false,
        message:
          'The website couldn’t be reached, so this may not have been posted. Check the group ' +
          'before trying again.',
      })
    }
    // Brings the new post into the list below
    router.refresh()
  }

  // Payload puts what comes before a list outside the list's margins
  return (
    <Gutter>
      <section aria-labelledby={`${id}-heading`} className={baseClass}>
        <h2 className={`${baseClass}__heading`} id={`${id}-heading`}>
          Post to GroupMe
        </h2>
        <p className={`${baseClass}__help`}>
          Everyone in the church’s GroupMe group sees what’s posted here, from the church’s bot. A
          long announcement goes out as several messages of up to{' '}
          {MESSAGE_LIMIT.toLocaleString('en-US')} characters.
        </p>
        {!configured && (
          <Banner type="info">
            GroupMe isn’t set up yet, so posting is switched off. An admin can set it up as “GroupMe
            announcements” in docs/OPERATIONS.md describes.
          </Banner>
        )}

        <label className="field-label" htmlFor={`${id}-text`}>
          Announcement
        </label>
        <textarea
          aria-describedby={`${id}-count`}
          className={`${baseClass}__text`}
          id={`${id}-text`}
          maxLength={MAX_LENGTH}
          onChange={(e) => setText(e.target.value)}
          rows={8}
          value={text}
        />
        <p className={`${baseClass}__count`} id={`${id}-count`}>
          {text.length.toLocaleString('en-US')} of {MAX_LENGTH.toLocaleString('en-US')} characters
        </p>

        {written && parts.length > 0 && (
          <div className={`${baseClass}__preview`}>
            <h3 className={`${baseClass}__subheading`}>
              Goes out as {count(parts.length, 'message')}
            </h3>
            <ol className={`${baseClass}__messages`}>
              {parts.map((part, i) => (
                <li key={i}>
                  <div className={`${baseClass}__message`}>{part}</div>
                  <div className={`${baseClass}__meta`}>
                    {parts.length > 1 && `Message ${i + 1} of ${parts.length}, `}
                    {count(part.length, 'character')}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}
        {written && error && <p className={`${baseClass}__error`}>{error}</p>}

        <Button
          buttonStyle="primary"
          disabled={!configured || Boolean(error)}
          onClick={() => openModal(CONFIRM_MODAL)}
        >
          Post to GroupMe…
        </Button>
        <ConfirmationModal
          body={
            `Everyone in the church’s GroupMe group will see this` +
            (parts.length > 1 ? `, as ${parts.length} messages` : '') +
            '. The website can’t take it back once it’s posted.'
          }
          confirmingLabel="Posting…"
          confirmLabel="Post"
          heading="Post to GroupMe?"
          modalSlug={CONFIRM_MODAL}
          onConfirm={post}
        />

        {/* Always on the page, so screen readers announce how the post went */}
        <div role="status">{outcome?.ok && <Banner type="success">{outcome.message}</Banner>}</div>
        <div role="alert">
          {outcome && !outcome.ok && <Banner type="error">{outcome.message}</Banner>}
        </div>
      </section>
    </Gutter>
  )
}
