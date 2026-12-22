// Warnings under a field in the admin: what an editor's choice will do on the site, shown as soon
// as it's made. They only warn: a save or a publish always goes ahead, so editors stay in control.
// The wording and the checks are here, where the configs and the tests can read them; FieldWarning
// (src/fields/FieldWarning.tsx) shows them.
import type { CustomComponent, UploadField } from 'payload'

import { dayOf, isDay, localDate } from '@/utilities/churchTime'

/**
 * Whether a date field's value is a day after today in Coloma. A bare YYYY-MM-DD is that day; an
 * instant (the date picker's noon UTC, or a stored time) is the day it is in Coloma.
 */
export function isAfterToday(value: unknown, now: Date = new Date()): boolean {
  if (typeof value !== 'string' && !(value instanceof Date)) return false
  if (!isDay(value) && Number.isNaN(new Date(value).getTime())) return false
  return dayOf(value) > localDate(now)
}

/** Under a sermon's Date when it's after today */
export const FUTURE_SERMON_WARNING =
  'This date is in the future. Once published, the sermon shows first in the lists, on the home ' +
  'page and in the podcast right away. To publish it later, use Schedule Publish instead.'

/** Under a hymn's Date introduced when it's after today */
export const FUTURE_HYMN_WARNING =
  'This date is in the future. Once saved, the hymn shows first on the home page and the ' +
  'Resources page right away. To show it from that day on, add it on that day instead.'

/** Under a bulletin's Sunday when it's still to come */
export const FUTURE_BULLETIN_WARNING =
  'This Sunday hasn’t come yet. Once saved, the website shows this PDF as the newest bulletin ' +
  'right away, and won’t save the Google Doc that Sunday.'

/** A date field's warning while its day is after today: `message` says what happens, and instead */
export const futureDateWarning = (message: string): CustomComponent => ({
  path: '@/fields/FieldWarning#FutureDateWarning',
  clientProps: { message },
})

/**
 * The narrowest photo that fills the wide band at the top of a page: the band takes the 1600
 * copy on a 1440-pixel-wide screen (see "How pages show photos" in docs/OPERATIONS.md)
 */
export const HERO_PHOTO_MIN_WIDTH = 1600

/** What a hero photo's help says it should be */
export const HERO_PHOTO_SIZE = `at least ${HERO_PHOTO_MIN_WIDTH} pixels across`

const CHOOSE_WIDE = `Choose a landscape photo ${HERO_PHOTO_SIZE}.`

/**
 * What's wrong with a photo for the wide band at the top of a page, as visitors would see it: one
 * at least as tall as it is wide shows only a slice, and a narrow one is stretched. Nothing when
 * it suits the band, or its size isn't known.
 */
export function widePhotoWarning({
  width,
  height,
}: {
  width?: number | null
  height?: number | null
}): string | undefined {
  if (!width || !height) return undefined
  if (height >= width) {
    const shape = height > width ? 'taller than it is wide' : 'square'
    return (
      `This photo is ${shape}, so the wide band at the top shows only a slice of it. ` + CHOOSE_WIDE
    )
  }
  if (width < HERO_PHOTO_MIN_WIDTH) {
    return (
      `This photo is only ${width} pixels across, so it looks blurry stretched across a ` +
      `computer screen. ${CHOOSE_WIDE}`
    )
  }
  return undefined
}

/**
 * A photo field for the wide band at the top of a page, which warns under it when the photo
 * chosen doesn't suit the band (widePhotoWarning). Any photo can still be chosen.
 */
export const withWidePhotoWarning = <F extends UploadField>(
  field: F,
  /** Which band the photo fills: 'heading' follows the Height field beside it */
  band: 'full' | 'short' | 'heading' = 'full',
): F => ({
  ...field,
  admin: {
    ...field.admin,
    components: {
      ...field.admin?.components,
      afterInput: [
        band === 'full'
          ? '@/fields/FieldWarning#WidePhotoWarning'
          : { path: '@/fields/FieldWarning#WidePhotoWarning', clientProps: { band } },
      ],
    },
  },
})
