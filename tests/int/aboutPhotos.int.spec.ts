// @vitest-environment node
import { readdirSync } from 'node:fs'
import path from 'node:path'
import type { StaticImageData } from 'next/image'
import { describe, expect, it, vi } from 'vitest'

import { toAboutContent } from '@/AboutPage/data'
import { ABOUT_DEFAULTS } from '@/AboutPage/defaults'
import { ABOUT_PHOTO_CREDITS } from '@/AboutPage/images/credits'
import type { WeeklyService } from '@/events/arrange'
import { serviceKey } from '@/events/weekly'
import type { AboutPage } from '@/payload-types'

// Nothing here is cached or refreshed: only the About page's content is made
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

const dir = path.resolve(process.cwd(), 'src/AboutPage/images')
const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

describe('About page photos', () => {
  it('has at least one photo', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.each(files)('%s has a complete credit', (file) => {
    const credit = (
      ABOUT_PHOTO_CREDITS as Record<
        string,
        (typeof ABOUT_PHOTO_CREDITS)[keyof typeof ABOUT_PHOTO_CREDITS]
      >
    )[file]
    expect(credit).toBeDefined()
    expect(credit.photographer).not.toBe('')
    expect(credit.pageUrl).toMatch(/^https:\/\/www\.pexels\.com\/photo\//)
    expect(credit.license).toBe('Pexels License')
    expect(credit.downloaded).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('has no credit for a missing file', () => {
    expect(Object.keys(ABOUT_PHOTO_CREDITS).sort()).toEqual([...files].sort())
  })
})

describe('which built-in photo each service gets', () => {
  const image = (src: string) => ({ src, width: 1600, height: 800 }) as StaticImageData
  const photos = {
    hero: { image: image('/hero.jpg'), alt: '' },
    services: [1, 2, 3, 4].map((n) => ({ image: image(`/service-${n}.jpg`), alt: `Service ${n}` })),
  }
  const service = (title: string, weekday: number, time: string | null) =>
    ({ title, weekday, time }) as WeeklyService
  const [school, morning, evening, wednesday] = ABOUT_DEFAULTS.services
  // Each row's photo, by its place among the built-in ones (made for the default services, in order)
  const places = (services: AboutPage['services'], weekly: WeeklyService[] | null) =>
    toAboutContent({ about: { ...ABOUT_DEFAULTS, services }, weekly, photos }).services.map(
      ({ photo }) => photos.services.indexOf(photo as (typeof photos.services)[number]),
    )
  const CALENDAR = [
    service('Sunday School', 0, '09:45'),
    service('Morning Worship', 0, '11:00'),
    service('Evening Worship', 0, '18:00'),
    service('Bible Study and Prayer Meeting', 3, '18:30'),
  ]

  it('is the one made for its service, wherever its row is', () => {
    expect(places([school, morning, evening, wednesday], CALENDAR)).toEqual([0, 1, 2, 3])
    expect(places([wednesday, school, morning, evening], CALENDAR)).toEqual([3, 0, 1, 2])
  })

  it('follows the service’s title, whatever its case, spaces or quotes, through a new time or day', () => {
    const row = (picked: WeeklyService) => ({ calendarService: serviceKey(picked), lines: [] })
    const moved = [
      service(' sunday school ', 0, '09:30'),
      service('Evening Worship', 4, '19:00'),
      service('Morning Worship', 0, '10:30'),
    ]
    expect(places(moved.map(row), moved)).toEqual([0, 2, 1])
  })

  it('else goes by the day and time, as when a service is renamed in Google Calendar', () => {
    const renamed = [
      service('Lord’s Day Worship', 0, '11:00'),
      service('Midweek Prayer', 3, '18:30'),
      service('Sunday School', 0, '09:45'),
    ]
    // The rows picked the old titles, and follow the renames (src/AboutPage/serviceRows.ts)
    expect(places([morning, wednesday, school], renamed)).toEqual([1, 3, 0])
    // A row that picked a service under its new title gets the same photo
    const picked = renamed.map((picked) => ({ calendarService: serviceKey(picked), lines: [] }))
    expect(places(picked, renamed)).toEqual([1, 3, 0])
  })

  it('goes by the service each row stored while the calendar was never read', () => {
    expect(places([evening, school], null)).toEqual([2, 0])
  })
})
