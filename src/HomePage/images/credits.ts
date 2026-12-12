/**
 * Where each built-in Home page photo came from. All are free to use under the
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

export const PHOTO_CREDITS = {
  'hero.jpg': {
    photographer: 'Freek Wolsink',
    pageUrl: 'https://www.pexels.com/photo/open-hymnal-on-church-pulpit-in-warm-light-33120490/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'what-to-expect.jpg': {
    photographer: 'Zeal Creative Studios',
    pageUrl:
      'https://www.pexels.com/photo/diverse-congregation-holding-hymn-book-indoors-32632180/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'community-coffee.jpg': {
    photographer: 'Vitaly Gariev',
    pageUrl:
      'https://www.pexels.com/photo/senior-friends-enjoying-coffee-together-indoors-39191570/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'community-bible-study.jpg': {
    photographer: 'Tima Miroshnichenko',
    pageUrl: 'https://www.pexels.com/photo/a-people-doing-bible-study-6860826/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'community-meal.jpg': {
    photographer: 'Cedric Fauntleroy',
    pageUrl: 'https://www.pexels.com/photo/a-group-of-friends-eating-together-7220804/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
  'community-pews.jpg': {
    photographer: 'Brett Sayles',
    pageUrl: 'https://www.pexels.com/photo/glory-to-god-book-3633711/',
    license: LICENSE,
    downloaded: DOWNLOADED,
  },
} as const satisfies Record<string, PhotoCredit>
