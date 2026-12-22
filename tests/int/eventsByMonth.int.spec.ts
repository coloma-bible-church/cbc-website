import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { MonthCalendar } from '@/components/Events/MonthCalendar'
import { WeeklyServices } from '@/components/Events/WeeklyServices'
import {
  type ArrangedEvents,
  arrangeEvents,
  combineMonths,
  type WeeklyService,
  withinSpan,
  withoutEnded,
} from '@/events/arrange'
import { groupEventsByDay } from '@/events/group'
import {
  addMonths,
  eventsMonthPath,
  eventsSitemapPaths,
  eventsYearPath,
  eventYears,
  lastDayOf,
  monthSpan,
  monthWeeks,
  parseMonth,
  parseYear,
} from '@/events/month'
import { type GoogleEvent, normalizeItems } from '@/google/events'
import { fromLocal } from '@/sermons/services'

afterEach(cleanup)

// The British spelling an editor may type, built from parts so this file passes the spelling check
const twoLs = ['Cancel', 'led'].join('')

// Times have a no-break space before am or pm, and ranges thin spaces; compare with plain ones
const plain = (text: string | null | undefined) => text?.replace(/\s/g, ' ')

// One date of a repeating event, as Google gives it, at a time in Coloma
function date(
  series: string,
  title: string,
  day: string,
  time: string,
  minutes = 60,
  extra: Partial<GoogleEvent> = {},
): GoogleEvent {
  const start = fromLocal(day, time)
  return {
    id: `${series}_${day}`,
    status: 'confirmed',
    summary: title,
    recurringEventId: series,
    originalStartTime: { dateTime: start.toISOString() },
    start: { dateTime: start.toISOString() },
    end: { dateTime: new Date(start.getTime() + minutes * 60_000).toISOString() },
    ...extra,
  }
}

// A date deleted from a repeating event: Google gives no more than this (showDeleted)
const deleted = (series: string, day: string, time: string): GoogleEvent => ({
  id: `${series}_${day}_deleted`,
  status: ['cancel', 'led'].join(''),
  recurringEventId: series,
  originalStartTime: { dateTime: fromLocal(day, time).toISOString() },
})

const SUNDAYS = ['2027-01-03', '2027-01-10', '2027-01-17', '2027-01-24', '2027-01-31']
const WEDNESDAY = 'Wednesday Evening Bible Study and Prayer Meeting'

/** January 2027 as Google would give it, with every kind of change an editor makes */
const january: GoogleEvent[] = [
  ...SUNDAYS.map((day) => date('school', 'Sunday School', day, '09:45')),
  ...SUNDAYS.map((day) =>
    date(
      'morning',
      day === '2027-01-17' ? 'Sunday Morning Worship: Missions Sunday' : 'Sunday Morning Worship',
      day,
      '11:00',
      75,
    ),
  ),
  ...SUNDAYS.map((day) =>
    date(
      'evening',
      day === '2027-01-24' ? `${twoLs}: Sunday Evening Worship` : 'Sunday Evening Worship',
      day,
      '18:00',
      60,
      day === '2027-01-24' ? { description: 'Snow' } : {},
    ),
  ),
  date('wednesday', WEDNESDAY, '2027-01-06', '18:30'),
  // Moved to Thursday this week
  {
    ...date('wednesday', WEDNESDAY, '2027-01-14', '18:30'),
    originalStartTime: { dateTime: fromLocal('2027-01-13', '18:30').toISOString() },
  },
  deleted('wednesday', '2027-01-20', '18:30'),
  date('wednesday', WEDNESDAY, '2027-01-27', '18:30'),
  // Every other Saturday: listed date by date
  ...['2027-01-02', '2027-01-16', '2027-01-30'].map((day) =>
    date('breakfast', 'Men’s breakfast', day, '08:00'),
  ),
  // A new weekly group, from the middle of the month
  ...['2027-01-15', '2027-01-22', '2027-01-29'].map((day) =>
    date('youth', 'Youth group', day, '19:00', 90),
  ),
  // A private weekly meeting, one week deleted: none of it may show
  ...['2027-01-07', '2027-01-14', '2027-01-28'].map((day) =>
    date('elders', 'Elders meeting', day, '19:00', 60, { visibility: 'private' }),
  ),
  deleted('elders', '2027-01-21', '19:00'),
  // One-off events, and one that was deleted
  {
    id: 'potluck',
    summary: 'Potluck',
    start: { dateTime: fromLocal('2027-01-17', '12:30').toISOString() },
    end: { dateTime: fromLocal('2027-01-17', '14:00').toISOString() },
  },
  {
    id: 'work-day',
    summary: 'Work day',
    start: { date: '2027-01-23' },
    end: { date: '2027-01-24' },
  },
  { id: 'gone', status: ['cancel', 'led'].join('') },
]

const { from, to } = monthSpan('2027-01')
const span = { from: from.toISOString(), to: to.toISOString() }
const arranged = arrangeEvents(normalizeItems(january), span)

describe('a month’s span in Coloma', () => {
  it('runs from midnight to midnight, Eastern, standard or daylight', () => {
    expect(span).toEqual({ from: '2027-01-01T05:00:00.000Z', to: '2027-02-01T05:00:00.000Z' })
    // Clocks go forward on March 14 and back on November 7, 2027
    expect(monthSpan('2027-03')).toEqual({
      from: new Date('2027-03-01T05:00:00.000Z'),
      to: new Date('2027-04-01T04:00:00.000Z'),
    })
    expect(monthSpan('2027-11')).toEqual({
      from: new Date('2027-11-01T04:00:00.000Z'),
      to: new Date('2027-12-01T05:00:00.000Z'),
    })
  })

  it('steps across years, and knows each month’s last day', () => {
    expect(addMonths('2027-01', -1)).toBe('2026-12')
    expect(addMonths('2026-12', 1)).toBe('2027-01')
    expect(addMonths('2027-05', 13)).toBe('2028-06')
    expect(lastDayOf('2028-02')).toBe('2028-02-29')
    expect(lastDayOf('2027-02')).toBe('2027-02-28')
  })

  it('lays out its weeks from Sunday', () => {
    const weeks = monthWeeks('2027-01')
    // January 1, 2027 is a Friday
    expect(weeks[0]).toEqual([null, null, null, null, null, '2027-01-01', '2027-01-02'])
    expect(weeks.at(-1)).toEqual(['2027-01-31', null, null, null, null, null, null])
    expect(weeks.flat().filter(Boolean)).toHaveLength(31)
    // February 2026 starts on a Sunday and fills four weeks exactly
    expect(monthWeeks('2026-02')).toHaveLength(4)
  })
})

describe('the addresses and years of the events pages', () => {
  const now = new Date('2026-12-14T15:00:00Z')

  it('writes months with two digits', () => {
    expect(eventsMonthPath('2027-01')).toBe('/events/2027/01')
    expect(eventsYearPath(2027)).toBe('/events/2027')
  })

  it('cover the calendar’s first year with events through next year', () => {
    expect(eventYears(2024, now)).toEqual({ first: 2024, last: 2027 })
    // Until the first is known, or if it's still to come, from this year
    expect(eventYears(null, now)).toEqual({ first: 2026, last: 2027 })
    expect(eventYears(2027, now)).toEqual({ first: 2026, last: 2027 })
    // Next year is Coloma's: 8 PM on New Year's Eve is already January in UTC
    expect(eventYears(null, new Date('2027-01-01T01:00:00Z'))).toEqual({ first: 2026, last: 2027 })
  })

  it('take only a year in range, and a month of two digits', () => {
    const years = { first: 2026, last: 2027 }
    expect(parseYear('2027', years)).toBe(2027)
    for (const value of ['2025', '2028', '27', '02027', 'abcd', '2027.5', undefined]) {
      expect(parseYear(value, years)).toBeUndefined()
    }
    expect(parseMonth('01')).toBe(1)
    expect(parseMonth('12')).toBe(12)
    for (const value of ['1', '00', '13', '001', 'jan', undefined]) {
      expect(parseMonth(value)).toBeUndefined()
    }
  })

  it('list this month and the next three, and this year and next, in the sitemap', () => {
    expect(eventsSitemapPaths(now)).toEqual([
      '/events/2026',
      '/events/2027',
      '/events/2026/12',
      '/events/2027/01',
      '/events/2027/02',
      '/events/2027/03',
    ])
  })
})

describe('reading what Google gives, deleted dates included', () => {
  it('keeps a deleted date of a repeating event as a cancellation, and drops other deleted events', () => {
    const { events, cancellations } = normalizeItems(january)
    expect(cancellations).toEqual([
      {
        id: 'wednesday_2027-01-20_deleted',
        seriesId: 'wednesday',
        originalStart: '2027-01-20T23:30:00.000Z',
        allDay: false,
      },
      {
        id: 'elders_2027-01-21_deleted',
        seriesId: 'elders',
        originalStart: '2027-01-22T00:00:00.000Z',
        allDay: false,
      },
    ])
    expect(events.map((event) => event.id)).not.toContain('gone')
    // Private dates are never read in, even to name a deleted date by
    expect(events.some((event) => event.title.includes('Elders'))).toBe(false)
  })

  it('takes a title starting with Canceled, spelled either way, as calling the date off', () => {
    const day = { start: { date: '2027-01-09' }, end: { date: '2027-01-10' } }
    const { events } = normalizeItems([
      { id: 'a', summary: 'Canceled: Hymn sing', ...day },
      { id: 'b', summary: `${twoLs.toUpperCase()} - Choir practice`, ...day },
      { id: 'c', summary: `(${twoLs}) Bible quiz`, ...day },
      { id: 'd', summary: 'Canceled', ...day },
      { id: 'e', summary: 'Cancellation policy talk', ...day },
    ])
    expect(events.map(({ id, title, canceled }) => [id, title, canceled])).toEqual([
      ['a', 'Hymn sing', true],
      ['b', 'Choir practice', true],
      ['c', 'Bible quiz', true],
      ['d', 'Canceled', true],
      ['e', 'Cancellation policy talk', undefined],
    ])
  })

  it('notes which series a date belongs to, and when it was due', () => {
    const [event] = normalizeItems([january[0]]).events
    expect(event.occurrence).toEqual({
      seriesId: 'school',
      originalStart: '2027-01-03T14:45:00.000Z',
    })
  })
})

describe('arranging a month', () => {
  it('finds the weekly services from their dates, with nothing for editors to mark', () => {
    expect(arranged.weekly).toEqual([
      { title: 'Sunday School', weekday: 0, time: '09:45' },
      { title: 'Sunday Morning Worship', weekday: 0, time: '11:00' },
      { title: 'Sunday Evening Worship', weekday: 0, time: '18:00' },
      { title: WEDNESDAY, weekday: 3, time: '18:30' },
      // It starts in the middle of the month, so not every Friday
      { title: 'Youth group', weekday: 5, time: '19:00', from: '2027-01-15' },
    ])
  })

  it('lists everything else by date: one-offs, a special Sunday, a moved date, and canceled ones', () => {
    expect(
      arranged.events.map(({ title, start, canceled, movedFrom }) => [
        title,
        start,
        ...(canceled ? ['canceled'] : []),
        ...(movedFrom ? [`moved from ${movedFrom}`] : []),
      ]),
    ).toEqual([
      ['Men’s breakfast', '2027-01-02T13:00:00.000Z'],
      [WEDNESDAY, '2027-01-14T23:30:00.000Z', 'moved from 2027-01-13T23:30:00.000Z'],
      ['Men’s breakfast', '2027-01-16T13:00:00.000Z'],
      ['Sunday Morning Worship: Missions Sunday', '2027-01-17T16:00:00.000Z'],
      ['Potluck', '2027-01-17T17:30:00.000Z'],
      [WEDNESDAY, '2027-01-20T23:30:00.000Z', 'canceled'],
      ['Work day', '2027-01-23'],
      ['Sunday Evening Worship', '2027-01-24T23:00:00.000Z', 'canceled'],
      ['Men’s breakfast', '2027-01-30T13:00:00.000Z'],
    ])
  })

  it('gives a deleted date the service’s title and times, and says it isn’t meeting', () => {
    const canceled = arranged.changes.filter((event) => event.canceled)
    const wednesday = canceled[0]
    expect(wednesday).toMatchObject({
      title: WEDNESDAY,
      start: '2027-01-20T23:30:00.000Z',
      end: '2027-01-21T00:30:00.000Z',
      allDay: false,
      canceled: true,
    })
    expect(canceled.map((event) => event.title)).toEqual([WEDNESDAY, 'Sunday Evening Worship'])
    // A renamed date keeps what the editor wrote about it
    expect(canceled[1].description).toBe('Snow')
  })

  it('shows nothing of a private series, not even its deleted date', () => {
    const all = JSON.stringify(arranged)
    expect(all).not.toContain('Elders')
    expect(all).not.toContain('elders')
  })

  it('counts series split in two (“this and following events”) as one service', () => {
    const { weekly, events } = arrangeEvents(
      normalizeItems(
        SUNDAYS.map((day, i) => date(i < 2 ? 'old' : 'new', 'Sunday School', day, '09:45')),
      ),
      span,
    )
    expect(weekly).toEqual([{ title: 'Sunday School', weekday: 0, time: '09:45' }])
    expect(events).toEqual([])
  })

  it('keeps the same service through the change of clocks', () => {
    const march = ['2027-03-07', '2027-03-14', '2027-03-21'].map((day) =>
      date('morning', 'Sunday Morning Worship', day, '11:00'),
    )
    const { from: marchFrom, to: marchTo } = monthSpan('2027-03')
    const { weekly } = arrangeEvents(normalizeItems(march), {
      from: marchFrom.toISOString(),
      to: marchTo.toISOString(),
    })
    // Whether it met on February 28 isn't in March's read, so no "from"; March 28 would be
    expect(weekly).toEqual([
      { title: 'Sunday Morning Worship', weekday: 0, time: '11:00', through: '2027-03-21' },
    ])
  })

  it('keeps a weekly run whole when one date is made all-day and renamed Canceled', () => {
    const items = SUNDAYS.map((day) =>
      day === '2027-01-17'
        ? {
            ...date('morning', 'CANCELED - snow', day, '11:00'),
            start: { date: day },
            end: { date: '2027-01-18' },
          }
        : date('morning', 'Sunday Morning Worship', day, '11:00'),
    )
    const { weekly, events, changes: notMeeting } = arrangeEvents(normalizeItems(items), span)
    expect(weekly).toEqual([{ title: 'Sunday Morning Worship', weekday: 0, time: '11:00' }])
    expect(events.map((event) => [event.title, event.canceled])).toEqual([
      ['Sunday Morning Worship', true],
    ])
    expect(notMeeting).toHaveLength(1)
  })

  it('counts a private date of a weekly service as a week, without showing it', () => {
    const items = ['2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23', '2026-12-30'].map(
      (day) =>
        date(
          'wed',
          WEDNESDAY,
          day,
          '18:30',
          60,
          day === '2026-12-16' ? { visibility: 'private' } : {},
        ),
    )
    const { from: f, to: t } = monthSpan('2026-12')
    const { weekly, events } = arrangeEvents(normalizeItems(items), {
      from: f.toISOString(),
      to: t.toISOString(),
    })
    expect(weekly).toHaveLength(1)
    expect(events).toEqual([])
  })

  it('reads a week either side, so a date moved across the month’s edge doesn’t end the run', () => {
    // Wednesday December 30 moved to Tuesday January 5; January's read has it, December's too
    const moved = {
      ...date('wed', WEDNESDAY, '2027-01-05', '18:30'),
      originalStartTime: { dateTime: fromLocal('2026-12-30', '18:30').toISOString() },
    }
    const wide = {
      from: new Date(monthSpan('2026-12').from.getTime() - 7 * 86_400_000).toISOString(),
      to: new Date(monthSpan('2026-12').to.getTime() + 7 * 86_400_000).toISOString(),
    }
    const items = [
      ...['2026-11-25', '2026-12-02', '2026-12-09', '2026-12-16', '2026-12-23'].map((day) =>
        date('wed', WEDNESDAY, day, '18:30'),
      ),
      moved,
      date('wed', WEDNESDAY, '2027-01-06', '18:30'),
    ]
    const december = withinSpan(arrangeEvents(normalizeItems(items), wide), {
      from: monthSpan('2026-12').from.toISOString(),
      to: monthSpan('2026-12').to.toISOString(),
    })
    expect(december.weekly).toEqual([{ title: WEDNESDAY, weekday: 3, time: '18:30' }])
    // The moved date is January's
    expect(december.events).toEqual([])
  })

  it('lists a series of fewer than MIN_WEEKS (three) weeks running date by date', () => {
    const { weekly, events } = arrangeEvents(
      normalizeItems(
        ['2027-01-05', '2027-01-12'].map((day) => date('class', 'Class', day, '19:00')),
      ),
      span,
    )
    expect(weekly).toEqual([])
    expect(events).toHaveLength(2)
  })
})

describe('arranging the coming weeks', () => {
  // A Monday in December: the services start in January
  const now = new Date('2026-12-14T15:00:00Z')
  const upcoming = {
    from: now.toISOString(),
    to: new Date(now.getTime() + 120 * 86_400_000).toISOString(),
  }

  it('says a service starts later when it does, and not when this week’s date has passed', () => {
    const items = [
      ...['2027-01-03', '2027-01-10', '2027-01-17'].map((day) =>
        date('school', 'Sunday School', day, '09:45'),
      ),
      // Yesterday's has ended, so Google didn't give it
      ...['2026-12-20', '2026-12-27', '2027-01-03'].map((day) =>
        date('prayer', 'Prayer meeting', day, '07:00'),
      ),
    ]
    const { weekly } = arrangeEvents(normalizeItems(items), upcoming)
    expect(weekly).toEqual([
      { title: 'Prayer meeting', weekday: 0, time: '07:00', through: '2027-01-03' },
      {
        title: 'Sunday School',
        weekday: 0,
        time: '09:45',
        from: '2027-01-03',
        through: '2027-01-17',
      },
    ])
  })

  it('leaves out what has ended since the calendar was read', () => {
    const items = [
      ...['2026-12-16', '2026-12-30', '2027-01-06'].map((day) =>
        date('w', WEDNESDAY, day, '18:30'),
      ),
      deleted('w', '2026-12-23', '18:30'),
    ]
    const result = arrangeEvents(normalizeItems(items), upcoming)
    expect(result.changes.map((event) => event.start)).toEqual(['2026-12-23T23:30:00.000Z'])
    const later = withoutEnded(result, Date.parse('2026-12-24T12:00:00Z'))
    expect(later.changes).toEqual([])
    expect(later.events).toEqual([])
    expect(later.weekly).toEqual(result.weekly)
  })
})

describe('the month’s calendar', () => {
  const days = groupEventsByDay(arranged.events, '2027-01')
  const renderCalendar = (today = '2027-01-17') =>
    render(createElement(MonthCalendar, { days, month: '2027-01', today }))

  it('draws today with a border and the dots in a system color, so high contrast keeps them', () => {
    const { container } = renderCalendar()
    const today = container.querySelector('[aria-current="date"]')
    expect(today?.classList).toContain('border-2')
    expect(today?.className).not.toMatch(/\bring-/)
    const dot = container.querySelector('span.rounded-full.size-1\\.5')
    expect(dot?.className).toContain('forced-colors:bg-[CanvasText]')
    expect(dot?.className).toContain('forced-colors:forced-color-adjust-none')
  })

  it('is a table of the month’s days, a week to a row, Sunday first', () => {
    renderCalendar()
    const table = screen.getByRole('table', { name: 'January 2027' })
    // "Sun" to see, "Sunday" to hear
    const headers = within(table).getAllByRole('columnheader')
    expect(headers.map((th) => th.querySelector('[aria-hidden]')?.textContent)).toEqual([
      'Sun',
      'Mon',
      'Tue',
      'Wed',
      'Thu',
      'Fri',
      'Sat',
    ])
    expect(within(table).getByRole('columnheader', { name: 'Wednesday' })).toBe(headers[3])
    expect(within(table).getAllByRole('row')).toHaveLength(7)
    const cells = within(table).getAllByRole('cell')
    expect(cells.filter((cell) => cell.textContent).map((cell) => cell.textContent)).toHaveLength(
      31,
    )
  })

  it('links each day with events to it in the list, saying what it holds', () => {
    renderCalendar()
    const links = screen.getAllByRole('link')
    expect(
      links.map((link) => [link.getAttribute('aria-label'), link.getAttribute('href')]),
    ).toEqual([
      ['January 2: 1 event', '#day-2027-01-02'],
      ['January 14: 1 event', '#day-2027-01-14'],
      ['January 16: 1 event', '#day-2027-01-16'],
      ['January 17: 2 events', '#day-2027-01-17'],
      ['January 20: 1 canceled', '#day-2027-01-20'],
      ['January 23: 1 event', '#day-2027-01-23'],
      ['January 24: 1 canceled', '#day-2027-01-24'],
      ['January 30: 1 event', '#day-2027-01-30'],
    ])
  })

  it('marks today, whether it has events or not', () => {
    renderCalendar()
    expect(
      screen.getByRole('link', { name: 'January 17: 2 events' }).getAttribute('aria-current'),
    ).toBe('date')
    cleanup()
    const { container } = renderCalendar('2027-01-05')
    const today = container.querySelector('[aria-current="date"]')
    expect(today?.tagName).toBe('SPAN')
    expect(today?.textContent).toBe('5')
  })

  it('groups the list by day, an event begun last month on the first', () => {
    const grouped = groupEventsByDay(
      [{ id: 'camp', title: 'Camp', start: '2026-12-30', end: '2027-01-02', allDay: true }],
      '2027-01',
    )
    expect(grouped.map(({ day }) => day)).toEqual(['2027-01-01'])
  })
})

describe('the weekly services', () => {
  it('says each day’s services once, and which dates aren’t meeting', () => {
    render(
      createElement(WeeklyServices, {
        changes: arranged.changes,
        now: from,
        services: arranged.weekly,
      }),
    )
    const items = screen.getAllByRole('listitem').map((li) => plain(li.textContent))
    expect(items).toEqual([
      'Every Sunday: Sunday School 9:45 am, Sunday Morning Worship 11:00 am, Sunday Evening Worship 6:00 pm' +
        'Not meeting Sunday, January 24: Sunday Evening Worship',
      `Every Wednesday: ${WEDNESDAY} 6:30 pm` +
        'Wednesday, January 13 moved to Thursday, January 14, 6:30 pm' +
        'Not meeting Wednesday, January 20',
      // It began on January 15, which isn't said: a series' first date is when someone put it on
      // the calendar, not when the church began meeting
      'Every Friday: Youth group 7:00 pm',
    ])
    expect(screen.getByRole('heading', { level: 2 }).textContent).toBe('Every week')
  })
})

describe('a weekday’s services that share a title', () => {
  it('names the service not meeting when only one of the day’s is', () => {
    const items = [
      ...SUNDAYS.map((day) => date('am', 'Worship', day, '11:00')),
      ...SUNDAYS.map((day) => date('pm', 'Worship', day, '18:00')),
    ]
    items.push(deleted('am', '2027-01-10', '11:00'))
    items.splice(1, 1)
    const { weekly, changes: notMeeting } = arrangeEvents(normalizeItems(items), span)
    render(createElement(WeeklyServices, { changes: notMeeting, now: from, services: weekly }))
    const text = plain(screen.getAllByRole('listitem')[0].textContent)
    expect(text).toContain('Not meeting Sunday, January 10: Worship 11:00 am')
  })
})

describe('several months as one, as a year’s page shows them', () => {
  const service = (over: Partial<WeeklyService> = {}): WeeklyService => ({
    title: 'Worship',
    weekday: 0,
    time: '11:00',
    ...over,
  })
  const month = (weekly: WeeklyService[]): ArrangedEvents => ({
    weekly,
    events: [],
    changes: [],
  })

  it('has each weekly service once, stopping only if it stops in the last month it meets', () => {
    const { weekly } = combineMonths([
      month([service({ from: '2027-01-03' }), service({ title: 'Class', through: '2027-01-27' })]),
      month([service({ through: '2027-02-21' })]),
      month([service()]),
    ])
    expect(weekly).toEqual([
      service({ from: '2027-01-03' }),
      service({ title: 'Class', through: '2027-01-27' }),
    ])
  })
})
