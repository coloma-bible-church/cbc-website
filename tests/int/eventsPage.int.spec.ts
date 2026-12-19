// @vitest-environment node
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { bulletinsPath, parseBulletinPage } from '@/bulletins/paths'
import { EventList } from '@/components/Events/EventList'
import { calendarSubscribeLinks } from '@/components/Events/SubscribeLinks'
import { groupEventsByMonth } from '@/events/group'
import { linkifyText } from '@/events/linkify'
import type { CalendarEvent } from '@/google/events'

vi.mock('@/google/upcomingEvents', () => ({ getUpcomingEvents: vi.fn() }))

const now = new Date('2026-12-11T15:00:00Z')

const timed = (id: string, start: string, end: string, extra = {}): CalendarEvent => ({
  id,
  title: `Event ${id}`,
  start,
  end,
  allDay: false,
  ...extra,
})

describe('grouping events by month', () => {
  it('groups by the month in Coloma, not UTC', () => {
    // 11 PM on Dec 31 in Coloma is already January in UTC
    const events = [
      timed('a', '2026-12-20T15:00:00Z', '2026-12-20T16:00:00Z'),
      timed('b', '2027-01-01T04:30:00Z', '2027-01-01T05:30:00Z'),
      { id: 'c', title: 'C', start: '2027-01-02', end: '2027-01-02', allDay: true },
    ]
    const months = groupEventsByMonth(events, now)
    expect(months.map((m) => [m.label, m.events.map((e) => e.id)])).toEqual([
      ['December 2026', ['a', 'b']],
      ['January 2027', ['c']],
    ])
  })

  it('puts an event that is still going on in this month', () => {
    const ongoing = { id: 'x', title: 'Camp', start: '2026-11-28', end: '2026-12-14', allDay: true }
    expect(groupEventsByMonth([ongoing], now)[0].label).toBe('December 2026')
  })

  it('returns nothing for no events', () => {
    expect(groupEventsByMonth([], now)).toEqual([])
  })
})

describe('linking addresses in a description', () => {
  it('links web addresses and leaves sentence punctuation out', () => {
    expect(linkifyText('Sign up at https://example.org/join. Thanks!')).toEqual([
      { text: 'Sign up at ' },
      { text: 'https://example.org/join', href: 'https://example.org/join' },
      { text: '. Thanks!' },
    ])
  })

  it('keeps a bracket that belongs to the address', () => {
    expect(linkifyText('(see https://example.org/a_(b))')[1].href).toBe('https://example.org/a_(b)')
    expect(linkifyText('(see https://example.org/a)')[1].href).toBe('https://example.org/a')
  })

  it('leaves plain text alone, and never links other schemes', () => {
    expect(linkifyText('Bring a dish')).toEqual([{ text: 'Bring a dish' }])
    expect(linkifyText('javascript:alert(1)')).toEqual([{ text: 'javascript:alert(1)' }])
  })
})

describe('the events list', () => {
  it('shows date, time, place and a description with safe links', () => {
    const html = renderToStaticMarkup(
      React.createElement(EventList, {
        now,
        events: [
          timed('a', '2026-12-13T15:30:00Z', '2026-12-13T16:45:00Z', {
            location: 'Fellowship hall',
            description: 'Details: https://example.org/x\nSecond line',
          }),
          { id: 'b', title: 'Day of prayer', start: '2026-12-24', end: '2026-12-24', allDay: true },
        ],
      }),
    )
    expect(html).toContain('December 2026')
    expect(html).toContain('Sunday, December 13')
    expect(html).toContain('10:30')
    expect(html).toContain('Fellowship hall')
    // A link in a description opens in the same tab, as links do, so with no rel
    expect(html).toContain('href="https://example.org/x">https://example.org/x</a>')
    // The place's directions open in a new tab; the description's link doesn't
    expect(html).not.toContain('https://example.org/x" rel=')
    expect(html).toContain('whitespace-pre-line')
    expect(html).toContain('All day')
  })
})

describe('the bulletins list address', () => {
  it('uses ?page= only after the first page', () => {
    expect(bulletinsPath(1)).toBe('/bulletins')
    expect(bulletinsPath(3)).toBe('/bulletins?page=3')
  })

  it('reads the page number, falling back to the first', () => {
    expect(parseBulletinPage('4')).toBe(4)
    expect(parseBulletinPage(undefined)).toBe(1)
    expect(parseBulletinPage('0')).toBe(1)
    expect(parseBulletinPage('-2')).toBe(1)
    expect(parseBulletinPage('abc')).toBe(1)
    expect(parseBulletinPage(['2', '3'])).toBe(2)
  })
})

describe('the links to follow the calendar', () => {
  it('add it to Google Calendar by its id in base64, and subscribe others to its iCal feed', () => {
    const links = calendarSubscribeLinks('abc123@group.calendar.google.com')
    expect(links.google).toBe(
      `https://calendar.google.com/calendar/r?cid=${Buffer.from('abc123@group.calendar.google.com')
        .toString('base64')
        .replace(/=+$/, '')}`,
    )
    expect(links.google).not.toMatch(/=$/)
    expect(links.ical).toBe(
      'webcal://calendar.google.com/calendar/ical/abc123%40group.calendar.google.com/public/basic.ics',
    )
  })
})
