/**
 * Where each built-in About page photo came from. All are free to use under the
 * Pexels License (no attribution required); credits are kept anyway.
 * Keyed by the file name in this folder.
 */
export type PhotoCredit = {
  photographer: string
  pageUrl: string
  license: string
  downloaded: string
}

const LICENSE = 'Pexels License'
const DOWNLOADED = '2026-12-11'

export const ABOUT_PHOTO_CREDITS = {
  'hero.jpg': {
    photographer: 'Thomas Shockey',
    pageUrl: 'https://www.pexels.com/photo/a-church-on-the-grass-field-6780859/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'sunday-school.jpg': {
    photographer: 'Daniel & Hannah Snipes',
    pageUrl: 'https://www.pexels.com/photo/women-engaged-in-bible-study-at-church-31968500/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'sunday-morning.jpg': {
    photographer: 'Caleb Oquendo',
    pageUrl: 'https://www.pexels.com/photo/community-gathering-in-a-church-setting-39008709/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'sunday-evening.jpg': {
    photographer: 'Chris Flaten',
    pageUrl: 'https://www.pexels.com/photo/an-interior-of-a-church-5767823/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'wednesday.jpg': {
    photographer: 'Luis Quintero',
    pageUrl: 'https://www.pexels.com/photo/person-placing-hands-on-bible-2258251/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
} as const satisfies Record<string, PhotoCredit>
