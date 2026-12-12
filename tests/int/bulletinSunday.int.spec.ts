// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  bulletinFilename,
  bulletinTitle,
  dayRange,
  lastSnapshotSunday,
  nextSnapshotSunday,
  snapshotSunday,
  sundayDay,
  sundayValue,
  weekdayOf,
} from '@/bulletins/sunday'

describe('a bulletin’s Sunday', () => {
  it('is stored as noon in Coloma, in winter and summer', () => {
    expect(sundayValue('2026-12-13')).toBe('2026-12-13T17:00:00.000Z')
    expect(sundayValue('2026-07-05')).toBe('2026-07-05T16:00:00.000Z')
  })

  it('reads back as the same day, however it was given', () => {
    expect(sundayDay(sundayValue('2026-12-13'))).toBe('2026-12-13')
    expect(sundayDay('2026-12-13')).toBe('2026-12-13')
    // Payload's date picker sends noon UTC of the day picked
    expect(sundayDay('2026-12-13T12:00:00.000Z')).toBe('2026-12-13')
    expect(sundayDay(new Date('2026-07-05T12:00:00.000Z'))).toBe('2026-07-05')
  })

  it('is titled and named by its date', () => {
    expect(bulletinTitle('2026-12-13')).toBe('Sunday, December 13, 2026')
    expect(bulletinFilename('2026-12-13')).toBe('2026-12-13-bulletin.pdf')
    expect(weekdayOf('2026-12-13')).toBe('Sunday')
    expect(weekdayOf('2026-12-12')).toBe('Saturday')
  })

  it('is found by the whole day in Coloma', () => {
    expect(dayRange('2026-12-13')).toEqual({
      from: '2026-12-13T05:00:00.000Z',
      to: '2026-12-14T05:00:00.000Z',
    })
    // The day clocks go back: 25 hours long
    expect(dayRange('2026-11-01')).toEqual({
      from: '2026-11-01T04:00:00.000Z',
      to: '2026-11-02T05:00:00.000Z',
    })
  })
})

describe('snapshotSunday', () => {
  const at = (iso: string) => snapshotSunday(new Date(iso))

  it('is due on a Sunday from 10:30 until noon Eastern Standard Time', () => {
    // December: UTC-5, so 10:30 to noon is 15:30 to 17:00 UTC
    expect(at('2026-12-13T15:29:59Z')).toBeNull()
    expect(at('2026-12-13T15:30:00Z')).toBe('2026-12-13')
    expect(at('2026-12-13T16:59:59Z')).toBe('2026-12-13')
    expect(at('2026-12-13T17:00:00Z')).toBeNull()
  })

  it('is due on a Sunday from 10:30 until noon Eastern Daylight Time', () => {
    // July: UTC-4, so 10:30 to noon is 14:30 to 16:00 UTC
    expect(at('2026-07-05T14:29:59Z')).toBeNull()
    expect(at('2026-07-05T14:30:00Z')).toBe('2026-07-05')
    expect(at('2026-07-05T15:59:59Z')).toBe('2026-07-05')
    expect(at('2026-07-05T16:00:00Z')).toBeNull()
  })

  it('follows the clock on the Sundays it changes', () => {
    // Clocks go forward at 2 AM on March 8, 2026: 10:30 is already EDT
    expect(at('2026-03-08T14:30:00Z')).toBe('2026-03-08')
    expect(at('2026-03-08T14:29:00Z')).toBeNull()
    // And back at 2 AM on November 1, 2026: 10:30 is EST
    expect(at('2026-11-01T15:30:00Z')).toBe('2026-11-01')
    expect(at('2026-11-01T14:30:00Z')).toBeNull()
  })

  it('is never due on another day, even when it’s Sunday in UTC', () => {
    // Saturday at 10:45 AM
    expect(at('2026-12-12T15:45:00Z')).toBeNull()
    // Monday at 11 AM
    expect(at('2026-12-14T16:00:00Z')).toBeNull()
    // Saturday 7:30 PM in Coloma, Sunday 00:30 in UTC
    expect(at('2026-12-13T00:30:00Z')).toBeNull()
  })
})

describe('the last and next snapshot Sundays', () => {
  const last = (iso: string) => lastSnapshotSunday(new Date(iso))

  it('counts a Sunday once its snapshot time is over', () => {
    // Sunday 11:59 AM: still the Sunday before
    expect(last('2026-12-13T16:59:00Z')).toBe('2026-12-06')
    // Sunday noon: this Sunday
    expect(last('2026-12-13T17:00:00Z')).toBe('2026-12-13')
    // Saturday, Monday
    expect(last('2026-12-19T15:00:00Z')).toBe('2026-12-13')
    expect(last('2026-12-14T15:00:00Z')).toBe('2026-12-13')
  })

  it('names the next one', () => {
    expect(nextSnapshotSunday(new Date('2026-12-13T16:59:00Z'))).toBe('2026-12-13')
    expect(nextSnapshotSunday(new Date('2026-12-13T17:00:00Z'))).toBe('2026-12-20')
  })
})
