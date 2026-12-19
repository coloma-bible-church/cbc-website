/**
 * Which copy of the website this is, from the SITE_ENVIRONMENT app setting that main.bicep gives
 * the web app:
 *
 * - production: the live site (and the restore drill's short-lived copy of it).
 * - staging: the staging site, a test copy with content and accounts from a recent backup
 *   (docs/OPERATIONS.md, "Staging"). Email (but for password resets), GroupMe and Google (but for
 *   the public calendar, where it has an API key for it) are switched off, search engines are kept
 *   away, and every page says it's the staging site.
 * - local: SITE_ENVIRONMENT unset or empty, as on a developer's computer and in the tests.
 *
 * Any other value counts as staging, so a mistyped name switches the outside services off rather
 * than on. The build reads it too (next.config.ts, next-sitemap.config.cjs), for what Next.js fixes
 * at build time: the X-Robots-Tag header and robots.txt.
 */
export type SiteEnvironment = 'production' | 'staging' | 'local'

export function siteEnvironment(): SiteEnvironment {
  const value = process.env.SITE_ENVIRONMENT?.trim().toLowerCase()
  if (!value) return 'local'
  return value === 'production' ? 'production' : 'staging'
}

/**
 * Whether this is the staging site, where nothing may reach the church's GroupMe or Google, but
 * for reading the public calendar, and no email may reach anyone but password resets
 */
export const isStaging = (): boolean => siteEnvironment() === 'staging'

/** What the staging site says about itself, on every page and in the admin */
export const STAGING_NOTICE =
  'This is the staging site, a test copy of the Coloma Bible Church website. Nothing done here ' +
  'reaches the real website.'

const STAGING_CONTENT =
  'Its content and accounts come from a recent backup, with passwords and private details taken ' +
  'out, and a refresh replaces all of it.'

/** What's switched off on the staging site, for the admin */
export const STAGING_SWITCHED_OFF =
  'It sends only password-reset emails, posts nothing to GroupMe and reads nothing from Google. ' +
  STAGING_CONTENT

/** The same, on a staging site that reads the public calendar with an API key */
export const STAGING_SWITCHED_OFF_BUT_CALENDAR =
  'It sends only password-reset emails, posts nothing to GroupMe and reads nothing from Google ' +
  `but the church’s public calendar. ${STAGING_CONTENT}`

/**
 * How to sign in to the staging site, on its sign-in page: its accounts are the live site's,
 * copied without their passwords (docs/OPERATIONS.md, "Staging")
 */
export const STAGING_SIGN_IN =
  'Sign in with your own email address. Passwords aren’t copied from the real website: choose ' +
  '“Forgot password?” below, and the email it sends lets you set one for the staging site, ' +
  'different from your real one. A refresh from the real website clears it again.'
