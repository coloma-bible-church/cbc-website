import type { Payload, TypedUser } from 'payload'
import React from 'react'

import { canEdit } from '@/access/roles'
import { findBulletinFor } from '@/bulletins/find'
import {
  bulletinTitle,
  lastSnapshotSunday,
  nextSnapshotSunday,
  SNAPSHOT_WINDOW,
} from '@/bulletins/sunday'
import type { ServiceCheck } from '@/google/serviceCheck'
import { getGoogleStatus, type GoogleCheck, type GoogleStatus as Status } from '@/google/status'

import './GoogleStatus.scss'

const baseClass = 'google-status'

// The list waits this long for Google at most; the check carries on, for the next look
const WAIT_MS = 8_000
const waited = (): Promise<undefined> =>
  new Promise((resolve) => setTimeout(() => resolve(undefined), WAIT_MS))

const MARKS: Record<GoogleCheck['state'], string> = {
  ok: '✓',
  failed: '✗',
  'not-set-up': '–',
  skipped: '–',
  attention: '!',
}

function Check({ label, check }: { label: string; check: GoogleCheck }) {
  return (
    <li className={`${baseClass}__check ${baseClass}__check--${check.state}`}>
      <span aria-hidden="true" className={`${baseClass}__mark`}>
        {MARKS[check.state]}
      </span>{' '}
      <strong>{label}:</strong> {check.summary}
      {check.fix && <span className={`${baseClass}__fix`}>What to do: {check.fix}</span>}
    </li>
  )
}

// The weekly services line, with a note for each thing to fix and each thing worth knowing
function ServicesCheck({ check }: { check: ServiceCheck }) {
  return (
    <li className={`${baseClass}__check ${baseClass}__check--${check.state}`}>
      <span aria-hidden="true" className={`${baseClass}__mark`}>
        {MARKS[check.state]}
      </span>{' '}
      <strong>Weekly services:</strong> {check.summary}
      {check.notes.length + check.info.length > 0 && (
        <ul className={`${baseClass}__notes`}>
          {check.notes.map((note) => (
            <li key={note}>
              <strong>To fix:</strong> {note}
            </li>
          ))}
          {check.info.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      )}
    </li>
  )
}

/**
 * Above the list of bulletins, for those whose roles edit them: whether last Sunday's bulletin is missing,
 * when the next snapshot is taken, and whether the website can read the bulletin Doc and the
 * calendar from Google, with what to do when it can't. Google is asked at most every 3 minutes.
 */
export async function GoogleStatus({
  payload,
  user,
}: {
  payload: Payload
  user?: TypedUser | null
}) {
  if (!canEdit(user, 'bulletins')) return null
  const now = new Date()
  const last = lastSnapshotSunday(now)
  const [status, lastBulletin]: [Status | undefined, unknown] = await Promise.all([
    Promise.race([getGoogleStatus(), waited()]),
    findBulletinFor(payload, last).catch(() => undefined),
  ])
  const checks = status ? [status.signIn, status.bulletinDoc, status.calendar, status.services] : []
  const problem =
    !lastBulletin || checks.some((check) => check.state === 'failed' || check.state === 'attention')

  return (
    <section
      aria-labelledby={`${baseClass}-heading`}
      className={[baseClass, problem && `${baseClass}--problem`].filter(Boolean).join(' ')}
    >
      <h2 className={`${baseClass}__heading`} id={`${baseClass}-heading`}>
        Weekly bulletin and Google
      </h2>
      {!lastBulletin && (
        <p className={`${baseClass}__missing`}>
          There’s no bulletin for {bulletinTitle(last)}. To add it, make the PDF in Google Docs
          (File &gt; Download &gt; PDF Document), choose Create New above, pick that Sunday and
          upload the PDF.
        </p>
      )}
      {!status ? (
        <p className={`${baseClass}__help`}>
          Google is taking a while to answer. Reload the page in a minute to see whether the website
          can read the bulletin Doc and the calendar.
        </p>
      ) : (
        <>
          <p className={`${baseClass}__help`}>
            {status.configured
              ? `The website saves the bulletin Doc here as a PDF every Sunday ${SNAPSHOT_WINDOW}. ` +
                `The next is ${bulletinTitle(nextSnapshotSunday(now))}.`
              : 'Bulletins aren’t saved from Google on this copy of the website: upload them here.'}
          </p>
          <ul className={`${baseClass}__list`}>
            <Check check={status.signIn} label="Signing in to Google" />
            {status.configured && <Check check={status.bulletinDoc} label="Bulletin Doc" />}
            {/* Also where the site can't sign in but reads the calendar with an API key (staging) */}
            {(status.configured || status.calendar.state !== 'not-set-up') && (
              <Check check={status.calendar} label="Calendar" />
            )}
            {status.services.state !== 'skipped' && <ServicesCheck check={status.services} />}
          </ul>
        </>
      )}
    </section>
  )
}
