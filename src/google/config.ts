import { hasManagedIdentity } from '@/utilities/managedIdentity'
import { isStaging } from '@/utilities/siteEnvironment'

/**
 * The app settings the site signs in to Google with (docs/OPERATIONS.md, "Google"). The deploy
 * sets them from GitHub variables; none is a secret (only the bulletin Doc's id is kept as one). Local development, the tests and the restore
 * drill's copy have none, and Google trusts only the live web app's identity anyway. The staging
 * site has none either, and switches signing in off whatever its settings say (OFF_ON_STAGING); it
 * may read the public calendar with an API key instead (calendarApiKey).
 */
export const SIGN_IN_SETTINGS = [
  'GOOGLE_AUDIENCE',
  'GOOGLE_WORKLOAD_PROVIDER',
  'GOOGLE_SERVICE_ACCOUNT',
] as const

const setting = (name: string): string | undefined => process.env[name]?.trim() || undefined

export type GoogleSignIn = {
  /** What the web app's Azure tokens for Google are issued for: api://<app id> */
  audience: string
  /** projects/<number>/locations/global/workloadIdentityPools/<pool>/providers/<provider> */
  workloadProvider: string
  /** The service account the site acts as, site-reader@<project>.iam.gserviceaccount.com */
  serviceAccount: string
}

/** What's missing for the site to sign in to Google: setting names, and the managed identity */
export function missingSignInSettings(): string[] {
  return [
    ...SIGN_IN_SETTINGS.filter((name) => !setting(name)),
    ...(hasManagedIdentity() ? [] : ['the App Service managed identity']),
  ]
}

/** Why the staging site never signs in to Google, for the admin and the logs */
export const OFF_ON_STAGING =
  'Google is switched off on the staging site, a test copy of the website: it never reads the ' +
  'church’s bulletin Doc or calendar.'

/** The same, on a staging site that reads the public calendar with an API key (calendarApiKey) */
export const OFF_ON_STAGING_BUT_CALENDAR =
  'Google is switched off on the staging site, a test copy of the website, but for the calendar: ' +
  'it never reads the church’s bulletin Doc, and reads the church’s public calendar with an API key.'

/**
 * How the site signs in to Google, or undefined where it can't (see missingSignInSettings), and
 * always on the staging site
 */
export function googleSignIn(): GoogleSignIn | undefined {
  if (isStaging() || missingSignInSettings().length) return undefined
  return {
    audience: setting('GOOGLE_AUDIENCE')!,
    // Google's own form starts //iam.googleapis.com/; the setting may have it or not
    workloadProvider: setting('GOOGLE_WORKLOAD_PROVIDER')!.replace(
      /^\/\/iam\.googleapis\.com\//,
      '',
    ),
    serviceAccount: setting('GOOGLE_SERVICE_ACCOUNT')!,
  }
}

/** The service account's address, for telling people what to share with it */
export const serviceAccountAddress = (): string | undefined => setting('GOOGLE_SERVICE_ACCOUNT')

/** The weekly bulletin Google Doc's id: the GOOGLE_BULLETIN_DOC setting */
export const bulletinDocId = (): string | undefined => setting('GOOGLE_BULLETIN_DOC')

/** The church's events Google Calendar's id: the GOOGLE_CALENDAR_ID setting */
export const calendarId = (): string | undefined => setting('GOOGLE_CALENDAR_ID')

/**
 * A Google API key that may only use the Calendar API: the GOOGLE_CALENDAR_API_KEY setting, which
 * only the staging site has (docs/OPERATIONS.md, "Staging"). The calendar is public, so the key
 * reads it where the site can't sign in as the service account. A secret all the same: it's never
 * logged, shown in the admin or put in an address.
 */
export const calendarApiKey = (): string | undefined => setting('GOOGLE_CALENDAR_API_KEY')

/**
 * How the site reads the calendar: as the service account wherever it can sign in (the live
 * site), else with the API key (the staging site, which can't), or not at all without the
 * calendar's id or either of those
 */
export function calendarAccess(): 'service-account' | 'api-key' | undefined {
  if (!calendarId()) return undefined
  if (googleSignIn()) return 'service-account'
  return calendarApiKey() ? 'api-key' : undefined
}

/** Whether the site can read the bulletin Doc: it can sign in, and knows the Doc */
export const bulletinConfigured = (): boolean => Boolean(googleSignIn() && bulletinDocId())

/** Whether the site can read the calendar: it knows the calendar, and can sign in or has the key */
export const calendarConfigured = (): boolean => Boolean(calendarAccess())

/**
 * The Doc's and calendar's ids aren't passwords, but they're kept out of the logs and the admin
 * anyway (the repository may become public, and logs get shared). Google's errors can quote
 * them, so they're blanked out of every message about Google. So are the calendar's API key,
 * access tokens and Azure's tokens, should anything ever echo one.
 */
export function redact(text: string): string {
  let result = text
  for (const [id, label] of [
    [bulletinDocId(), '<bulletin Doc>'],
    [calendarId(), '<calendar>'],
    [calendarApiKey(), '<API key>'],
  ] as const) {
    // As given, and as it appears in an address
    for (const form of id ? new Set([id, encodeURIComponent(id)]) : []) {
      result = result.split(form).join(label)
    }
  }
  return result
    .replace(/\bya29\.[\w.-]+/g, '<token>')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]*/g, '<token>')
}
