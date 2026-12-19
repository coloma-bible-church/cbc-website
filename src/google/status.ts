import { TIME_ZONE } from '@/sermons/services'
import { clockFromParts } from '@/utilities/clock'
import { isStaging } from '@/utilities/siteEnvironment'

import { googleAccessToken, GoogleError } from './auth'
import { type CalendarRead, DAYS_AHEAD, fetchUpcomingEvents } from './calendar'
import {
  bulletinDocId,
  calendarAccess,
  calendarId,
  missingSignInSettings,
  OFF_ON_STAGING,
  OFF_ON_STAGING_BUT_CALENDAR,
  serviceAccountAddress,
} from './config'
import { bulletinDocInfo, GOOGLE_DOC_TYPE } from './drive'
import { getServiceCheck, type ServiceCheck } from './serviceCheck'

const HELP = 'docs/OPERATIONS.md, “Google”'

// Editors see these fixes, but only the webmaster can change the website's settings
const forWebmaster = (detail: string) =>
  `Tell the webmaster, who can fix it. For the webmaster: ${detail} (${HELP}).`
// Uploading by hand works whatever is wrong with Google
const UPLOAD_MEANWHILE = 'Until it’s fixed, upload each Sunday’s bulletin here by hand.'

/** How one part of the connection to Google is doing */
export type GoogleCheck = {
  /**
   * ok: works. failed: doesn't. not-set-up: its setting is empty. skipped: signing in failed first.
   * attention: works, but something it shows needs fixing (only the weekly services line).
   */
  state: 'ok' | 'failed' | 'not-set-up' | 'skipped' | 'attention'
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
   * False where the site can't sign in to Google, as in local development and the restore drill,
   * or where signing in is switched off, as on the staging site. The calendar is checked there
   * too when the site has an API key for it (calendarApiKey in ./config).
   */
  configured: boolean
  serviceAccount: string | null
  checkedAt: string
  signIn: GoogleCheck
  bulletinDoc: GoogleCheck & { name?: string; lastEdited?: string }
  calendar: GoogleCheck & { name?: string; upcomingEvents?: number }
  /** Whether the pages show the church's weekly services as they should (./serviceCheck) */
  services: ServiceCheck
}

// What the connection checks make; the weekly services are checked after them
type ConnectionStatus = Omit<GoogleStatus, 'services'>

const editedFormat = new Intl.DateTimeFormat('en-US', {
  weekday: 'long',
  month: 'long',
  day: 'numeric',
  year: 'numeric',
  hour: 'numeric',
  minute: '2-digit',
  timeZone: TIME_ZONE,
})
/** "Sunday, December 13, 2026 at 9:58 am", with the time as the site writes one (src/utilities/clock.ts) */
const formatEdited = (time: number) => clockFromParts(editedFormat.formatToParts(time))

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

// Reading with the API key (the staging site's) instead of as the service account
function calendarKeyFix(err: unknown): string {
  const status = httpStatus(err)
  if (status === 400 || status === 403 || status === 404) {
    return forWebmaster(
      'this copy of the website reads the calendar with an API key (the GOOGLE_CALENDAR_API_KEY ' +
        'setting; on the staging site, the STAGING_GOOGLE_CALENDAR_API_KEY secret). Check that ' +
        'the key is current and may use the Google Calendar API, that the calendar is public with ' +
        'its event details, and that the GOOGLE_CALENDAR_ID variable is its id',
    )
  }
  return (
    'Google had a problem reading the calendar. Reload the page in a few minutes; if it keeps ' +
    'failing, tell the webmaster.'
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

/** The calendar's check, from reading the coming events (`how`: how it was read, if not said) */
function calendarCheck(
  read: PromiseSettledResult<CalendarRead>,
  fix: (err: unknown) => string,
  how = '',
): GoogleCheck & { name?: string; upcomingEvents?: number } {
  if (read.status === 'rejected') {
    return {
      state: 'failed',
      summary: `The website can’t read the calendar. ${message(read.reason)}`,
      fix: fix(read.reason),
    }
  }
  const count = read.value.events.length
  const name = read.value.calendarName
  return {
    state: 'ok',
    name,
    upcomingEvents: count,
    summary:
      `Reads “${name}”${how}: ${count === 1 ? '1 event' : `${count} events`} in the next ` +
      `${DAYS_AHEAD} days that the website can show.`,
  }
}

/**
 * Where the site can't sign in but reads the calendar with an API key (the staging site), the
 * calendar's check from reading it that way; elsewhere `otherwise`
 */
async function keyCalendarCheck(
  now: Date,
  otherwise: GoogleCheck,
): Promise<GoogleStatus['calendar']> {
  if (calendarAccess() !== 'api-key') return otherwise
  const [read] = await Promise.allSettled([fetchUpcomingEvents(now)])
  return calendarCheck(read, calendarKeyFix, ' with an API key')
}

async function checkConnection(now: Date): Promise<ConnectionStatus> {
  const checkedAt = now.toISOString()
  // Without signing in to Google; only the calendar may be read, with its API key
  if (isStaging()) {
    const notChecked: GoogleCheck = {
      state: 'not-set-up',
      summary: 'Not checked: Google is switched off here.',
    }
    const calendar = await keyCalendarCheck(now, notChecked)
    return {
      configured: false,
      serviceAccount: null,
      checkedAt,
      signIn: {
        state: 'not-set-up',
        summary: calendar === notChecked ? OFF_ON_STAGING : OFF_ON_STAGING_BUT_CALENDAR,
        fix: 'Nothing to fix. To try bulletins out here, upload one by hand.',
      },
      bulletinDoc: notChecked,
      calendar,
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
      calendar: await keyCalendarCheck(now, notChecked),
    }
  }

  const sa = serviceAccountAddress() ?? 'the service account'
  const status: ConnectionStatus = {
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
    const lastEdited = Number.isNaN(edited) ? undefined : formatEdited(edited)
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
    status.calendar = calendarCheck(calendar, (err) => calendarFix(err, sa))
  } else if (calendar.value) {
    status.calendar = calendarCheck({ ...calendar, value: calendar.value }, (err) =>
      calendarFix(err, sa),
    )
  }
  return status
}

/**
 * Checks the connection to Google now, and whether the pages show the weekly services as they
 * should. Never throws; see getGoogleStatus for a cached copy.
 */
export async function checkGoogleStatus(now: Date = new Date()): Promise<GoogleStatus> {
  const connection = await checkConnection(now)
  const { calendar } = connection
  const services: ServiceCheck =
    calendar.state === 'ok' || calendar.state === 'failed'
      ? await getServiceCheck(calendar.state === 'ok')
      : {
          state: 'skipped',
          summary: 'Not checked, since the website can’t read the calendar here.',
          notes: [],
          info: [],
        }
  return { ...connection, services }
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
