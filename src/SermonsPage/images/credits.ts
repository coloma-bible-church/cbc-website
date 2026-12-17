/**
 * Where each built-in Sermons page photo came from. Free to use under the Pexels License (no
 * attribution required); credits are kept anyway. Keyed by the file name in this folder.
 */
export type PhotoCredit = {
  photographer: string
  pageUrl: string
  license: string
  downloaded: string
}

export const PHOTO_CREDITS = {
  // A stand-in until the church's own photos are ready, resized to 2400px wide
  'sermons-hero.jpg': {
    photographer: 'Pavel Danilyuk',
    pageUrl: 'https://www.pexels.com/photo/person-standing-behind-a-podium-with-a-bible-8815042/',
    license: 'Pexels License',
    downloaded: '2026-12-11',
  },
} as const satisfies Record<string, PhotoCredit>
