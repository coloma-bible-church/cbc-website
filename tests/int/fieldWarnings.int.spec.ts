// @vitest-environment node
// Warnings under fields in the admin (src/fields/warnings.ts): which fields have them, what they
// say, and that they never stop a save
import type { Field, Payload, PayloadComponent } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { PHOTO_UPLOAD_NOTE } from '@/fields/photo'
import {
  FUTURE_BULLETIN_WARNING,
  FUTURE_HYMN_WARNING,
  FUTURE_SERMON_WARNING,
  HERO_PHOTO_MIN_WIDTH,
  isAfterToday,
  widePhotoWarning,
} from '@/fields/warnings'
import { addDays, fromLocal, localDate } from '@/utilities/churchTime'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Building the whole config can take a while when other test files run beside this one
vi.setConfig({ testTimeout: 60_000 })

// One Payload for the whole file, started before anything reads the config: the config fixes its
// database when it's first built, so building it any earlier would use .env's database, not the
// scratch one startTestPayload sets up
let payload: Payload
let stop: () => Promise<void>

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('field-warnings'))
})

afterAll(async () => {
  await stop?.()
})

describe('a day after today', () => {
  // Late on Saturday, December 19, 2026 in Coloma: already Sunday in UTC
  const now = fromLocal('2026-12-19', '23:30')

  it('goes by the day in Coloma', () => {
    expect(now.toISOString()).toBe('2026-12-20T04:30:00.000Z')
    // The date picker's noon UTC of the day picked
    expect(isAfterToday('2026-12-20T12:00:00.000Z', now)).toBe(true)
    expect(isAfterToday('2026-12-19T12:00:00.000Z', now)).toBe(false)
    // A stored sermon's time: Saturday evening, already Sunday in UTC
    expect(isAfterToday('2026-12-19T23:00:00.000Z', now)).toBe(false)
    expect(isAfterToday(fromLocal('2026-12-20', '09:45'), now)).toBe(true)
    // A bare day
    expect(isAfterToday('2026-12-20', now)).toBe(true)
    expect(isAfterToday('2026-12-19', now)).toBe(false)
    // A mistyped year
    expect(isAfterToday('2027-12-13T12:00:00.000Z', now)).toBe(true)
  })

  it('isn’t anything that isn’t a date', () => {
    for (const value of [null, undefined, '', 'soon', 20261220, {}]) {
      expect(isAfterToday(value, now), String(value)).toBe(false)
    }
  })

  it('is today’s date by default', () => {
    const today = localDate(new Date())
    expect(isAfterToday(`${addDays(today, 1)}T12:00:00.000Z`)).toBe(true)
    expect(isAfterToday(`${today}T12:00:00.000Z`)).toBe(false)
  })
})

describe('a photo for the wide band at the top of a page', () => {
  it('is warned about when it’s at least as tall as it is wide', () => {
    // The Resources page's photo in December 2026
    expect(widePhotoWarning({ width: 1707, height: 2560 })).toBe(
      'This photo is taller than it is wide, so the wide band at the top shows only a slice of ' +
        'it. Choose a landscape photo at least 1600 pixels across.',
    )
    expect(widePhotoWarning({ width: 2000, height: 2000 })).toBe(
      'This photo is square, so the wide band at the top shows only a slice of it. Choose a ' +
        'landscape photo at least 1600 pixels across.',
    )
  })

  it('is warned about when it’s narrower than 1600 pixels', () => {
    expect(HERO_PHOTO_MIN_WIDTH).toBe(1600)
    expect(widePhotoWarning({ width: 1599, height: 900 })).toBe(
      'This photo is only 1599 pixels across, so it looks blurry stretched across a computer ' +
        'screen. Choose a landscape photo at least 1600 pixels across.',
    )
  })

  it('isn’t when it’s wide enough, or its size isn’t known', () => {
    expect(widePhotoWarning({ width: 1600, height: 900 })).toBeUndefined()
    expect(widePhotoWarning({ width: 2560, height: 1707 })).toBeUndefined()
    expect(widePhotoWarning({ width: null, height: null })).toBeUndefined()
    expect(widePhotoWarning({})).toBeUndefined()
  })
})

type Found = { where: string; field: Field }

/** Every field, with where it is: "home-page: hero.photo", "pages: layout.pageHeading.photo" */
function* everyField(fields: Field[], where: string): Generator<Found> {
  for (const field of fields) {
    const name = 'name' in field && field.name ? field.name : undefined
    const here = name ? `${where}${where.endsWith(': ') ? '' : '.'}${name}` : where
    yield { where: here, field }
    if (field.type === 'tabs') {
      for (const tab of field.tabs) {
        const tabName = 'name' in tab && tab.name ? tab.name : undefined
        yield* everyField(
          tab.fields,
          tabName ? `${here}${here.endsWith(': ') ? '' : '.'}${tabName}` : here,
        )
      }
    } else if (field.type === 'blocks') {
      for (const block of field.blocks ?? []) {
        if (typeof block === 'object') yield* everyField(block.fields, `${here}.${block.slug}`)
      }
    } else if ('fields' in field) {
      yield* everyField(field.fields, here)
    }
  }
}

const afterInput = (field: Field): PayloadComponent[] => {
  const components = (field.admin as { components?: { afterInput?: PayloadComponent[] } })
    ?.components
  return components?.afterInput ?? []
}

const pathOf = (component: PayloadComponent) =>
  typeof component === 'string' ? component : (component as { path: string }).path

describe('the warnings in the admin', () => {
  let fields: Found[]

  beforeAll(async () => {
    const { config } = payload
    fields = [
      ...config.collections.flatMap((c) => [...everyField(c.fields, `${c.slug}: `)]),
      ...config.globals.flatMap((g) => [...everyField(g.fields, `${g.slug}: `)]),
    ]
  })

  const warnedBy = (component: string) =>
    fields.filter(({ field }) => afterInput(field).some((c) => pathOf(c) === component))

  it('point out a sermon’s, hymn’s or bulletin’s date after today, each saying what happens', () => {
    const warned = warnedBy('@/fields/FieldWarning#FutureDateWarning')
    expect(warned.map(({ where }) => where).sort()).toEqual([
      'bulletins: sunday',
      'hymns: introduced',
      'sermons: date',
    ])
    const message = (where: string) => {
      const { field } = warned.find((found) => found.where === where)!
      return (afterInput(field)[0] as { clientProps: { message: string } }).clientProps.message
    }
    expect(message('sermons: date')).toBe(FUTURE_SERMON_WARNING)
    expect(message('hymns: introduced')).toBe(FUTURE_HYMN_WARNING)
    expect(message('bulletins: sunday')).toBe(FUTURE_BULLETIN_WARNING)
    expect(FUTURE_BULLETIN_WARNING).toBe(
      'This Sunday hasn’t come yet. Once saved, the website shows this PDF as the newest ' +
        'bulletin right away, and won’t save the Google Doc that Sunday.',
    )
    expect(FUTURE_SERMON_WARNING).toBe(
      'This date is in the future. Once published, the sermon shows first in the lists, on the ' +
        'home page and in the podcast right away. To publish it later, use Schedule Publish ' +
        'instead.',
    )
  })

  it('check the photo at the top of each fixed page and of Pages, and no other photo', () => {
    const warned = warnedBy('@/fields/FieldWarning#WidePhotoWarning')
    expect(warned.map(({ where }) => where).sort()).toEqual([
      'about-page: hero.photo',
      'contact-page: hero.photo',
      'home-page: hero.photo',
      'pages: layout.pageHeading.photo',
      'resources-page: hero.photo',
      'sermons-page: hero.photo',
    ])
    for (const { where, field } of warned) {
      expect(field, where).toMatchObject({ type: 'upload', relationTo: 'media' })
      const help = (field.admin as { description: string }).description
      expect(help, where).toMatch(/^Optional\. A wide photo.*, at least 1600 pixels across\. /)
    }
    // Each field's band: the short one on Sermons, Resources and Contact, Height's on Pages
    const band = (where: string) =>
      (
        afterInput(warned.find((found) => found.where === where)!.field)[0] as {
          clientProps?: { band: string }
        }
      ).clientProps?.band ?? 'full'
    expect(Object.fromEntries(warned.map(({ where }) => [where, band(where)]))).toEqual({
      'about-page: hero.photo': 'full',
      'contact-page: hero.photo': 'short',
      'home-page: hero.photo': 'full',
      'pages: layout.pageHeading.photo': 'heading',
      'resources-page: hero.photo': 'short',
      'sermons-page: hero.photo': 'short',
    })
    // No help still asks for the old size
    for (const { where, field } of fields) {
      const help = (field.admin as { description?: unknown } | undefined)?.description
      if (typeof help === 'string') expect(help, where).not.toMatch(/2000 pixels/)
    }
  })

  describe('the focal point sentence', () => {
    const SENTENCE =
      'The site keeps the photo’s focal point in view; set it in Media under Edit Image.'

    it('ends the help of every photo field the site shows cropped, and no other', () => {
      const cropped = fields
        .filter(({ field }) => {
          const help = (field.admin as { description?: unknown } | undefined)?.description
          return typeof help === 'string' && help.endsWith(SENTENCE)
        })
        .map(({ where }) => where)
        .sort()
      expect(cropped).toEqual(
        [
          'about-page: services.photo',
          'about-page: hero.photo',
          'contact-page: hero.photo',
          'home-page: community.photos',
          'home-page: hero.photo',
          'home-page: whatToExpect.photo',
          'pages: layout.pageHeading.photo',
          'pages: layout.photoAndText.photo',
          'pages: layout.photoRows.rows.photo',
          'resources-page: hero.photo',
          'sermons-page: hero.photo',
        ].sort(),
      )
      for (const { where, field } of fields) {
        const help = (field.admin as { description?: unknown } | undefined)?.description
        if (typeof help === 'string' && help.endsWith(SENTENCE)) {
          expect(help, where).toMatch(/^(Optional\. )?[A-Z]/)
          expect(help, where).not.toMatch(/focal point so the important part/)
        }
      }
    })

    it('gives way, on the photos the Sermons role adds, to help that every role can follow', () => {
      for (const where of ['series: image', 'speakers: photo']) {
        const help = (
          fields.find((found) => found.where === where)!.field.admin as { description: string }
        ).description
        expect(help, where).toMatch(/^Optional\. /)
        expect(help.endsWith(PHOTO_UPLOAD_NOTE), where).toBe(true)
        expect(help, where).not.toMatch(/in Media/)
      }
      expect(PHOTO_UPLOAD_NOTE).toBe(
        'Set its Alt text (its description for people who can’t see it) and focal point as you ' +
          'upload it. To change them later, use Media, which needs the Pages role.',
      )
    })

    it('keeps the Optional start of the fields that have it', () => {
      for (const where of ['home-page: whatToExpect.photo', 'about-page: hero.photo']) {
        const help = (
          fields.find((found) => found.where === where)!.field.admin as {
            description: string
          }
        ).description
        expect(help, where).toMatch(/^Optional\. /)
      }
    })
  })
})

describe('saving', () => {
  const context = { disableRevalidate: true }

  it('isn’t stopped by a date after today: editors stay in control', async () => {
    const ahead = `${new Date().getUTCFullYear() + 1}-03-07T12:00:00.000Z`
    const sermon = await payload.create({
      collection: 'sermons',
      data: { title: 'Preached ahead', date: ahead, slug: 'preached-ahead', _status: 'published' },
      context,
    })
    expect(sermon._status).toBe('published')
    expect(isAfterToday(sermon.date)).toBe(true)

    const hymn = await payload.create({
      collection: 'hymns',
      data: { title: 'Be Thou My Vision', introduced: ahead },
      context,
    })
    expect(isAfterToday(hymn.introduced)).toBe(true)
  })
})
