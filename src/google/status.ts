import { TIME_ZONE } from '@/sermons/services'
import { isStaging } from '@/utilities/siteEnvironment'

import { googleAccessToken, GoogleError } from './auth'
import { DAYS_AHEAD, fetchUpcomingEvents } from './calendar'
import {
  bulletinDocId,
  calendarId,
  missingSignInSettings,
  OFF_ON_STAGING,
  serviceAccountAddress,
} from './config'
import { bulletinDocInfo, GOOGLE_DOC_TYPE } from './drive'

const HELP = 'docs/OPERATIONS.md, “Google”'

// Editors see these fixes, but only the webmaster can change the website's settings
const forWebmaster = (detail: string) =>
  `Tell the webmaster, who can fix it. For the webmaster: ${detail} (${HELP}).`
// Uploading by hand works whatever is wrong with Google
const UPLOAD_MEANWHILE = 'Until it’s fixed, upload each Sunday’s bulletin here by hand.'

/** How one part of the connection to Google is doing */
export type GoogleCheck = {
  /** ok: works. failed: doesn't. not-set-up: its setting is empty. skipped: signing in failed first. */
  state: 'ok' | 'failed' | 'not-set-up' | 'skipped'
  /** What was found, in plain words */
  summary: string
  /** What to do about it, when it isn't ok */
  fix?: string
}

/**
 * Whether the site can reach Google, read the bulletin Doc and read the calendar, for signed-in
 * staff. Holds no tokens and no Doc or calendar ids; the service account's address is there,
 * since that's what to share things with.
 */
export type GoogleStatus = {
  /**
   * False where Google isn't set up at all, as in local development and the restore drill, or is
   * switched off, as on the staging site
   */
  configured: boolean
  serviceAccount: string | null
  checkedAt: string
  signIn: GoogleCheck
  bulletinDoc: GoogleCheck & { name?: string; lastEdited?: string }
  calendar: GoogleCheck & { name?: string; upcomingEvents?: number }
}

const editedFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})

const message = (err: unknown) => (err instanceof Error ? err.message : String(err))
const httpStatus = (err: unknown) => (err instanceof GoogleError ? err.status : undefined)

function signInFix(err: unknown): string {
  const step = err instanceof GoogleError ? err.step : undefined
  if (step === 'azure-token') {
    return `${forWebmaster(
      'the web app couldn’t get its own Azure token for Google. Check that its identity is ' +
        'switched on, and that the GOOGLE_AUDIENCE variable is right',
    )} ${UPLOAD_MEANWHILE}`
  }
  if (step === 'token-exchange') {
    return `${forWebmaster(
      'Google didn’t accept the web app’s Azure identity. If the web app was made again, it ' +
        'has a new identity: run scripts/setup-google.sh again. Otherwise check the ' +
        'GOOGLE_AUDIENCE and GOOGLE_WORKLOAD_PROVIDER variables',
    )} ${UPLOAD_MEANWHILE}`
  }
  if (step === 'impersonation') {
    return `${forWebmaster(
      'Google didn’t let the web app act as the service account. Run scripts/setup-google.sh ' +
        'again, and check the GOOGLE_SERVICE_ACCOUNT variable',
    )} ${UPLOAD_MEANWHILE}`
  }
  return (
    'Reload the page in a few minutes. If it keeps failing, tell the webmaster. ' + UPLOAD_MEANWHILE
  )
}

const apiTurnedOff = (err: unknown) =>
  /SERVICE_DISABLED|accessNotConfigured|has not been used in project|is disabled/i.test(
    message(err),
  )

function docFix(err: unknown, sa: string): string {
  const status = httpStatus(err)
  if (apiTurnedOff(err)) {
    return `${forWebmaster(
      'the Google Drive API is switched off for the project: run scripts/setup-google.sh again',
    )} ${UPLOAD_MEANWHILE}`
  }
  if (status === 404 || status === 403) {
    return (
      `Whoever owns the bulletin Doc should share it with ${sa} as a Viewer, with Notify ` +
      'people unticked: the Doc only, never its folder. If it is shared, tell the webmaster, ' +
      'who can check that the GOOGLE_BULLETIN_DOC secret is the Doc’s id, from its address ' +
      `(${HELP}). ${UPLOAD_MEANWHILE}`
    )
  }
  return (
    'Google had a problem reading the Doc. Reload the page in a few minutes; if it keeps ' +
    `failing, tell the webmaster. ${UPLOAD_MEANWHILE}`
  )
}

function calendarFix(err: unknown, sa: string): string {
  const status = httpStatus(err)
  if (apiTurnedOff(err)) {
    return forWebmaster(
      'the Google Calendar API is switched off for the project: run scripts/setup-google.sh again',
    )
  }
  if (status === 404 || status === 403) {
    return (
      `Whoever owns the calendar should share it with ${sa}, with “See all event details”. ` +
      'If it is shared, tell the webmaster, who can check that the GOOGLE_CALENDAR_ID variable ' +
      `is the calendar’s id, from its settings under “Integrate calendar” (${HELP}).`
    )
  }
  return (
    'Google had a problem reading the calendar. Reload the page in a few minutes; if it keeps ' +
    'failing, tell the webmaster.'
  )
}

const notSetUp = (
  name: string,
  what: string,
  kind: 'secret' | 'variable',
  meanwhile = '',
): GoogleCheck => ({
  state: 'not-set-up',
  summary: `No ${what} is set: the ${name} setting is empty.`,
  fix: `${forWebmaster(`set the ${name} GitHub ${kind} and run the deploy`)}${meanwhile}`,
})

const skipped: GoogleCheck = {
  state: 'skipped',
  summary: 'Not checked, since the website couldn’t sign in to Google.',
}

/** Checks the connection to Google now. Never throws; see getGoogleStatus for a cached copy. */
export async function checkGoogleStatus(now: Date = new Date()): Promise<GoogleStatus> {
  const checkedAt = now.toISOString()
  // Without asking Google anything
  if (isStaging()) {
    const notChecked: GoogleCheck = {
      state: 'not-set-up',
      summary: 'Not checked: Google is switched off here.',
    }
    return {
      configured: false,
      serviceAccount: null,
      checkedAt,
      signIn: {
        state: 'not-set-up',
        summary: OFF_ON_STAGING,
        fix: 'Nothing to fix. To try bulletins out here, upload one by hand.',
      },
      bulletinDoc: notChecked,
      calendar: notChecked,
    }
  }
  const missing = missingSignInSettings()
  if (missing.length) {
    const summary = `Google isn’t set up on this copy of the website (missing ${missing.join(', ')}).`
    const notChecked: GoogleCheck = {
      state: 'not-set-up',
      summary: 'Not checked, since Google isn’t set up here.',
    }
    return {
      configured: false,
      serviceAccount: serviceAccountAddress() ?? null,
      checkedAt,
      signIn: {
        state: 'not-set-up',
        summary,
        fix:
          'If this is the live website, tell the webmaster: Google’s settings are missing, so ' +
          `the bulletin isn’t saved each Sunday (${HELP}). ${UPLOAD_MEANWHILE} On a test copy ` +
          'of the website, this is expected.',
      },
      bulletinDoc: notChecked,
      calendar: notChecked,
    }
  }

  const sa = serviceAccountAddress() ?? 'the service account'
  const status: GoogleStatus = {
    configured: true,
    serviceAccount: serviceAccountAddress() ?? null,
    checkedAt,
    signIn: { state: 'ok', summary: 'The website signs in to Google as the service account.' },
    bulletinDoc: skipped,
    calendar: skipped,
  }

  try {
    await googleAccessToken()
  } catch (err) {
    status.signIn = {
      state: 'failed',
      summary: `Signing in failed. ${message(err)}`,
      fix: signInFix(err),
    }
    return status
  }

  const [doc, calendar] = await Promise.allSettled([
    bulletinDocId() ? bulletinDocInfo() : Promise.resolve(undefined),
    calendarId() ? fetchUpcomingEvents(now) : Promise.resolve(undefined),
  ])

  if (!bulletinDocId()) {
    status.bulletinDoc = notSetUp(
      'GOOGLE_BULLETIN_DOC',
      'bulletin Doc',
      'secret',
      ` ${UPLOAD_MEANWHILE}`,
    )
  } else if (doc.status === 'rejected') {
    status.bulletinDoc = {
      state: 'failed',
      summary: `The website can’t read the bulletin Doc. ${message(doc.reason)}`,
      fix: docFix(doc.reason, sa),
    }
  } else if (doc.value && doc.value.mimeType !== GOOGLE_DOC_TYPE) {
    status.bulletinDoc = {
      state: 'failed',
      name: doc.value.name,
      summary: `“${doc.value.name}” isn’t a Google Doc, so it can’t be saved as a PDF.`,
      fix: `${forWebmaster(
        'set the GOOGLE_BULLETIN_DOC secret to the bulletin Google Doc’s id and run the deploy',
      )} ${UPLOAD_MEANWHILE}`,
    }
  } else if (doc.value) {
    const edited = Date.parse(doc.value.modifiedTime)
    const lastEdited = Number.isNaN(edited) ? undefined : editedFormat.format(edited)
    status.bulletinDoc = {
      state: 'ok',
      name: doc.value.name,
      lastEdited,
      summary: `Reads “${doc.value.name}”${lastEdited ? `, last edited ${lastEdited}` : ''}.`,
    }
  }

  if (!calendarId()) {
    status.calendar = notSetUp('GOOGLE_CALENDAR_ID', 'calendar', 'variable')
  } else if (calendar.status === 'rejected') {
    status.calendar = {
      state: 'failed',
      summary: `The website can’t read the calendar. ${message(calendar.reason)}`,
      fix: calendarFix(calendar.reason, sa),
    }
  } else if (calendar.value) {
    const count = calendar.value.events.length
    const name = calendar.value.calendarName
    status.calendar = {
      state: 'ok',
      name,
      upcomingEvents: count,
      summary:
        `Reads “${name}”: ${count === 1 ? '1 event' : `${count} events`} in the next ` +
        `${DAYS_AHEAD} days that the website can show.`,
    }
  }
  return status
}

// A few minutes, so the list of bulletins doesn't ask Google each time it's shown
const STATUS_CACHE_MS = 3 * 60 * 1000
let cached: { status: Promise<GoogleStatus>; at: number } | undefined

/** checkGoogleStatus, kept for 3 minutes */
export function getGoogleStatus(): Promise<GoogleStatus> {
  if (!cached || Date.now() - cached.at > STATUS_CACHE_MS) {
    cached = { status: checkGoogleStatus(), at: Date.now() }
  }
  return cached.status
}
