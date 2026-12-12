/**
 * Where each built-in Resources page photo came from. Free to use under the Pexels License (no
 * attribution required); credits are kept anyway. Keyed by the file name in this folder.
 */
export type PhotoCredit = {
  photographer: string
  pageUrl: string
  license: string
  downloaded: string
}

export const PHOTO_CREDITS = {
  'resources-hero.jpg': {
    photographer: 'Ralf Ruppert',
    pageUrl: 'https://www.pexels.com/photo/open-hymnal-with-musical-notes-in-low-light-40557886/',
    license: 'Pexels License',
    downloaded: '2026-12-11',
  },
} as const satisfies Record<string, PhotoCredit>
