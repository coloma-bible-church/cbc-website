/**
 * Which copy of the website this is, from the SITE_ENVIRONMENT app setting that main.bicep gives
 * the web app:
 *
 * - production: the live site (and the restore drill's short-lived copy of it).
 * - staging: the staging site, a test copy with content from a recent backup (docs/OPERATIONS.md,
 *   "Staging"). Email, GroupMe and Google are switched off (but for the public calendar, where it
 *   has an API key for it), search engines are kept away, and every page says it's the staging site.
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
 * Whether this is the staging site, where nothing may reach the church's email, GroupMe or Google,
 * but for reading the public calendar
 */
export const isStaging = (): boolean => siteEnvironment() === 'staging'

/** What the staging site says about itself, on every page and in the admin */
export const STAGING_NOTICE =
  'This is the staging site, a test copy of the Coloma Bible Church website. Nothing done here ' +
  'reaches the real website.'

const STAGING_CONTENT =
  'Its content comes from a recent backup, with people’s details taken out, and a refresh ' +
  'replaces all of it.'

/** What's switched off on the staging site, for the admin */
export const STAGING_SWITCHED_OFF =
  'It sends no email, posts nothing to GroupMe and reads nothing from Google. ' + STAGING_CONTENT

/** The same, on a staging site that reads the public calendar with an API key */
export const STAGING_SWITCHED_OFF_BUT_CALENDAR =
  'It sends no email, posts nothing to GroupMe and reads nothing from Google but the church’s ' +
  `public calendar. ${STAGING_CONTENT}`
