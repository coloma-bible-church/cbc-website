'use client'
import { Banner, Button, ConfirmationModal, useAuth, useConfig, useModal } from '@payloadcms/ui'
import { useRouter } from 'next/navigation'
import { formatAdminURL } from 'payload/shared'
import React, { useId, useMemo, useState } from 'react'

import { checkAnnouncement, MESSAGE_LIMIT } from '@/groupme/announcement'
import type { User } from '@/payload-types'

import './PostToGroupMeForm.scss'

export const CONFIRM_MODAL = 'confirm-groupme-post'

const baseClass = 'groupme-post'

const count = (n: number) => n.toLocaleString('en-US')

type Outcome = { ok: boolean; message: string }

/**
 * Where an editor writes an announcement for the church's GroupMe group, sees the message it will
 * go out as, signed with their name, and posts it once they've confirmed. The website posts it;
 * the browser never learns the bot's id.
 */
export function PostToGroupMeForm({
  configured,
  staging = false,
}: {
  configured: boolean
  /** The staging site, where posting is always switched off */
  staging?: boolean
}) {
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const { openModal } = useModal()
  const { user } = useAuth<User>()
  const router = useRouter()
  const id = useId()
  const [text, setText] = useState('')
  const [outcome, setOutcome] = useState<Outcome>()
  // Post chosen with nothing written, so the form says to write it first
  const [tried, setTried] = useState(false)
  // As it will be posted, name and all, so the count and preview match what the group gets
  const name = user?.name ?? ''
  const { message, error } = useMemo(() => checkAnnouncement(text, name), [text, name])
  const written = message !== ''
  const tooLong = message.length > MESSAGE_LIMIT
  const shownError = written || tried ? error : undefined
  // Kept in the tab order while it can't post, and described by why, rather than disabled
  const blocked = !configured || Boolean(error)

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
      if (res.ok) {
        setText('')
        setTried(false)
      }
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

  return (
    <section aria-labelledby={`${id}-heading`} className={baseClass}>
      <h2 className={`${baseClass}__heading`} id={`${id}-heading`}>
        Post to GroupMe
      </h2>
      <p className={`${baseClass}__help`}>
        Everyone in the church’s GroupMe group sees what’s posted here, as one message from the
        church’s bot, ending with your name so they know who it’s from. GroupMe takes up to{' '}
        {count(MESSAGE_LIMIT)} characters a message, your name included.
      </p>
      {!configured && (
        <div id={`${id}-off`}>
          <Banner type="info">
            {staging
              ? 'This is the staging site, so posting to GroupMe is switched off: nothing written ' +
                'here reaches the church’s group.'
              : 'GroupMe isn’t set up yet, so posting is switched off. An admin can set it up as ' +
                '“GroupMe announcements” in docs/OPERATIONS.md describes.'}
          </Banner>
        </div>
      )}

      <label className="field-label" htmlFor={`${id}-text`}>
        Announcement
      </label>
      {/* No maxLength: the browser would cut a long paste short without saying so, where the
          count below says how much to take out */}
      <textarea
        aria-describedby={`${id}-count ${id}-error`}
        aria-invalid={Boolean(shownError)}
        className={`${baseClass}__text`}
        id={`${id}-text`}
        onChange={(e) => setText(e.target.value)}
        rows={8}
        value={text}
      />
      <p
        className={`${baseClass}__count${tooLong ? ` ${baseClass}__count--over` : ''}`}
        id={`${id}-count`}
      >
        {count(message.length)} of {count(MESSAGE_LIMIT)} characters
      </p>

      {written && !error && (
        <div className={`${baseClass}__preview`}>
          <h3 className={`${baseClass}__subheading`}>Preview</h3>
          <div className={`${baseClass}__message`}>{message}</div>
        </div>
      )}
      {/* Always on the page, so screen readers announce what's wrong as it appears */}
      <p className={`${baseClass}__error`} id={`${id}-error`} role="alert">
        {shownError}
      </p>

      <Button
        buttonStyle="primary"
        className={blocked ? 'btn--disabled' : undefined}
        extraButtonProps={{
          'aria-describedby': configured ? `${id}-error` : `${id}-off ${id}-error`,
          'aria-disabled': blocked,
        }}
        onClick={() => {
          if (!blocked) openModal(CONFIRM_MODAL)
          // Otherwise the form already says what's stopping it
          else if (configured && !written) setTried(true)
        }}
      >
        Post to GroupMe…
      </Button>
      <ConfirmationModal
        body={
          'Everyone in the church’s GroupMe group will see this. The website can’t take it ' +
          'back once it’s posted.'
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
  )
}
