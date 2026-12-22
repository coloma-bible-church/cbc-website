// @vitest-environment node
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'

import { EventList } from '@/components/Events/EventList'
import { eventLocation } from '@/events/location'
import type { CalendarEvent } from '@/google/events'
import { DEFAULT_ADDRESS } from '@/SiteSettings/format'

describe('an event location', () => {
  it('shows the church address the footer’s way, linked to directions', () => {
    const place = eventLocation(
      'Coloma Bible Church, 211 Wilson St, Coloma, MI 49038, USA',
      DEFAULT_ADDRESS,
    )
    expect(place.kind).toBe('church')
    expect(place.text).toBe('211 Wilson St, Coloma, MI 49038')
    expect(place.href).toContain('google.com/maps/search')
  })
  it('keeps a room named before the church’s street', () => {
    const shown = (location: string) => eventLocation(location, DEFAULT_ADDRESS)
    const address = '211 Wilson St, Coloma, MI 49038'
    expect(shown('Fellowship Hall, 211 Wilson St')).toMatchObject({
      kind: 'church',
      text: `Fellowship Hall, ${address}`,
    })
    expect(shown('Nursery - 211 Wilson St, Coloma, MI').text).toBe(`Nursery, ${address}`)
    expect(shown('Coloma Bible Church Fellowship Hall, 211 Wilson St').text).toBe(
      `Fellowship Hall, ${address}`,
    )
    expect(shown('Fellowship Hall, 211 Wilson St').href).toBe(shown('211 Wilson St').href)
  })
  it.each([
    ['Fellowship Hall at 211 Wilson St', 'Fellowship Hall'],
    ['Fellowship Hall @ 211 Wilson St', 'Fellowship Hall'],
    ['Fellowship Hall at Coloma Bible Church, 211 Wilson St', 'Fellowship Hall'],
    ['Fellowship Hall of the Coloma Bible Church, 211 Wilson St', 'Fellowship Hall'],
    ['Coloma Bible Church (Fellowship Hall), 211 Wilson St', 'Fellowship Hall'],
    ['(Coloma Bible Church Fellowship Hall) 211 Wilson St', 'Fellowship Hall'],
    ['Fellowship Hall (Coloma Bible Church), 211 Wilson St', 'Fellowship Hall'],
    ['Coloma Bible Church’s Fellowship Hall, 211 Wilson St', 'Fellowship Hall'],
    ['The Coloma Bible Church, Fellowship Hall, 211 Wilson St', 'Fellowship Hall'],
    ['Fellowship Hall, Coloma Bible Church, Room 2, 211 Wilson St', 'Fellowship Hall, Room 2'],
    ['Room 2 (upstairs), 211 Wilson St', 'Room 2 (upstairs)'],
    ['(Upstairs) Nursery, 211 Wilson St', '(Upstairs) Nursery'],
    ['Check-in, 211 Wilson St', 'Check-in'],
    ['The Coloma Bible Church, 211 Wilson St', ''],
    ['Coloma Bible Church | 211 Wilson St', ''],
    ['At Coloma Bible Church (211 Wilson St)', ''],
  ])('tidies what is typed before the street: %s', (location, room) => {
    expect(eventLocation(location, DEFAULT_ADDRESS).text).toBe(
      [room, '211 Wilson St, Coloma, MI 49038'].filter(Boolean).join(', '),
    )
  })
  it('links another place to directions to it', () => {
    const place = eventLocation('Pin Pals, 1 Main St', DEFAULT_ADDRESS)
    expect(place).toMatchObject({ kind: 'place', text: 'Pin Pals, 1 Main St' })
    expect(place.href).toBe(
      'https://www.google.com/maps/search/?api=1&query=Pin%20Pals%2C%201%20Main%20St',
    )
  })
  it('links a web address as it is', () => {
    expect(eventLocation('https://zoom.us/j/1', DEFAULT_ADDRESS)).toEqual({
      kind: 'web',
      text: 'https://zoom.us/j/1',
      href: 'https://zoom.us/j/1',
    })
  })
  it('renders a link that opens in a new tab and says so', () => {
    const event: CalendarEvent = {
      id: 'a',
      title: 'Bowling Night',
      start: '2026-12-20T23:00:00Z',
      end: '2026-12-21T01:00:00Z',
      allDay: false,
      location: 'Pin Pals, 1 Main St',
    }
    const html = renderToStaticMarkup(
      React.createElement(EventList, {
        address: DEFAULT_ADDRESS,
        events: [event],
        now: new Date('2026-12-11T15:00:00Z'),
      }),
    )
    expect(html).toContain('target="_blank"')
    expect(html).toContain('(directions, opens in a new tab)')
    expect(html).toContain('Pin Pals, 1 Main St')
  })
  it('lets a long web address wrap instead of running off a narrow screen', () => {
    const html = renderToStaticMarkup(
      React.createElement(EventList, {
        address: DEFAULT_ADDRESS,
        events: [
          {
            id: 'b',
            title: 'Online study',
            start: '2026-12-20T23:00:00Z',
            end: '2026-12-21T01:00:00Z',
            allDay: false,
            location: 'https://zoom.us/j/12345678901?pwd=abcdefghijklmnopqrstuvwxyz',
          },
        ],
        now: new Date('2026-12-11T15:00:00Z'),
      }),
    )
    expect(html).toMatch(/<p class="[^"]*break-words[^"]*"><a[^>]*zoom\.us/)
  })
})
