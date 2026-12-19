import { describe, expect, it } from 'vitest'

import type { WeeklyService } from '@/events/arrange'
import { serviceKey } from '@/events/weekly'
import { serviceCheck, type ServiceCheckInput } from '@/google/serviceCheck'

const svc = (title: string, weekday: number, time: string): WeeklyService => ({
  title,
  weekday,
  time,
})
const school = svc('Sunday School', 0, '09:45')
const morning = svc('Morning Worship', 0, '11:00')
const evening = svc('Evening Worship', 0, '18:00')
const study = svc('Bible Study and Prayer Meeting', 3, '18:30')
const all = [school, morning, evening, study]

const row = (service: WeeklyService) => ({
  calendarService: serviceKey({
    title: service.title,
    weekday: service.weekday,
    time: service.time,
  }),
})

const input = (over: Partial<ServiceCheckInput> = {}): ServiceCheckInput => ({
  weekly: { services: all, source: 'calendar' },
  rows: all.map(row),
  sermonLabels: ['Sunday School', 'Morning Worship', 'Evening Worship'],
  calendarReadable: true,
  ...over,
})

describe('serviceCheck', () => {
  it('says what the pages show when all is well', () => {
    const check = serviceCheck(input())
    expect(check.state).toBe('ok')
    expect(check.notes).toEqual([])
    expect(check.info).toEqual([])
    expect(check.summary).toBe(
      'The home, About and Contact pages show 4 weekly services from the calendar: ' +
        'Sunday School\u00a0·\u00a0Sun\u00a09:45\u00a0am; Morning Worship\u00a0·\u00a0Sun\u00a011:00\u00a0am; ' +
        'Evening Worship\u00a0·\u00a0Sun\u00a06:00\u00a0pm; ' +
        'Bible Study and Prayer Meeting\u00a0·\u00a0Wed\u00a06:30\u00a0pm.',
    )
  })

  it('says 1 weekly service in the singular', () => {
    const check = serviceCheck(input({ rows: [row(morning)], sermonLabels: ['Morning Worship'] }))
    expect(check.state).toBe('ok')
    expect(check.summary).toContain('show 1 weekly service from the calendar')
    // The other three are information only
    expect(check.info).toHaveLength(3)
  })

  it('notes a sermon service no weekly event is titled like', () => {
    const check = serviceCheck(
      input({
        weekly: {
          services: [school, morning, { ...evening, title: 'Night Service' }],
          source: 'calendar',
        },
        rows: [row(school), row(morning)],
      }),
    )
    expect(check.state).toBe('attention')
    expect(check.notes).toEqual([
      'Sermons are filed under the service “Evening Worship”, but no weekly event on the ' +
        'calendar has that title (the calendar has: “Sunday School”, “Morning Worship” and ' +
        '“Night Service”). Retitle the event in Google Calendar, or tell the webmaster, who ' +
        'can rename the sermons’ service (docs/OPERATIONS.md, “Weekly services and ' +
        'cancellations”).',
    ])
  })

  it('matches sermon labels to titles ignoring case and spaces', () => {
    const check = serviceCheck(input({ sermonLabels: ['morning worship '], rows: all.map(row) }))
    expect(check.state).toBe('ok')
  })

  it('notes an About row whose service is gone', () => {
    const renamedAndMoved = svc('Lord’s Day Evening', 0, '17:00')
    const check = serviceCheck(
      input({
        weekly: { services: [school, morning, renamedAndMoved, study], source: 'calendar' },
        sermonLabels: [],
      }),
    )
    expect(check.state).toBe('attention')
    expect(check.notes).toEqual([
      'About page > Services has “Evening Worship”, which is no longer a weekly event on the ' +
        'calendar, so the About, home and Contact pages leave it out. Pick another service ' +
        'for that row, or delete it.',
    ])
    expect(check.info).toEqual([
      '“Lord’s Day Evening\u00a0·\u00a0Sun\u00a05:00\u00a0pm” meets every week on the calendar but has no row on the About page, so only the Events pages list it.',
    ])
  })

  it('does not call a renamed service gone: the pages follow it', () => {
    const renamed = { ...morning, title: 'Lord’s Day Worship' }
    const check = serviceCheck(
      input({
        weekly: { services: [school, renamed, evening, study], source: 'calendar' },
        sermonLabels: [],
      }),
    )
    expect(check.state).toBe('ok')
    expect(check.summary).toContain('Lord’s Day Worship')
  })

  it('notes that a weekly event has no About row, as information only', () => {
    const youth = svc('Youth Group', 5, '19:00')
    const check = serviceCheck(input({ weekly: { services: [...all, youth], source: 'calendar' } }))
    expect(check.state).toBe('ok')
    expect(check.info).toEqual([
      '“Youth Group\u00a0·\u00a0Fri\u00a07:00\u00a0pm” meets every week on the calendar but has no row on the About page, so only the Events pages list it.',
    ])
  })

  it('notes when the calendar has no weekly events', () => {
    const check = serviceCheck(
      input({ weekly: { services: [], source: 'calendar' }, rows: [row(morning)] }),
    )
    expect(check.state).toBe('attention')
    expect(check.notes[0]).toBe(
      'The calendar has no weekly events (an event that repeats every week), so the home, About ' +
        'and Contact pages show no service times.',
    )
    // Its row and the sermon labels are noted too
    expect(check.notes).toHaveLength(1 + 1 + 3)
  })

  it('notes a calendar never read, without blaming the rows or the sermons', () => {
    const check = serviceCheck(input({ weekly: { services: [], source: 'none' } }))
    expect(check.state).toBe('attention')
    expect(check.notes).toEqual([
      'The website hasn’t read the calendar yet, so the home, About and Contact pages show no ' +
        'service times.',
    ])
  })

  it('says the pages show the saved copy while the calendar can’t be read', () => {
    const check = serviceCheck(
      input({
        weekly: { services: all, source: 'saved', savedAt: '2026-12-18T20:05:00.000Z' },
        calendarReadable: false,
      }),
    )
    expect(check.state).toBe('ok')
    expect(check.info).toEqual([
      'The website can’t read the calendar right now, so the pages show the weekly services it ' +
        'read on Friday, December 18, 2026 at 3:05\u00a0pm.',
    ])
  })

  it('skips the comparisons it has no data for', () => {
    const check = serviceCheck(input({ rows: null, sermonLabels: null }))
    expect(check.state).toBe('ok')
    expect(check.notes).toEqual([])
  })

  it('notes an About page with no rows', () => {
    const check = serviceCheck(input({ rows: [], sermonLabels: [] }))
    expect(check.state).toBe('attention')
    expect(check.notes).toEqual([
      'About page > Services has no rows, so the home, About and Contact pages show no service times.',
    ])
  })
})
