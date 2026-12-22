import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Dot, dotted } from '@/components/Sermons/Dot'
import { SermonCard } from '@/components/Sermons/SermonCard'
import { SermonIndexList } from '@/components/Sermons/SermonIndex'
import type { SermonAudio } from '@/payload-types'
import type { SermonListItem } from '@/sermons/queries'

const NBSP = '\u00a0'

/** The words on the screen, without what only screen readers hear */
const shown = (element: Element) => {
  const copy = element.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
  return copy.textContent
}
/** What a screen reader reads out, without what it skips, its no-break spaces as spaces */
const heard = (element: Element) => {
  const copy = element.cloneNode(true) as Element
  copy.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
  return copy.textContent?.replace(/\u00a0/g, ' ')
}
const line = (parts: string[]) =>
  render(createElement('p', null, ...dotted(parts))).container.firstElementChild!

describe('a line of parts joined by dots, as the sermon lists show', () => {
  afterEach(cleanup)

  it('breaks after a dot, but never before a short last part', () => {
    // A space after each dot but the last, where a narrow line may break; none before a dot
    expect(shown(line(['Sunday, October 25, 2026', 'Evening Worship', '45 min']))).toBe(
      `Sunday, October 25, 2026${NBSP}· Evening Worship${NBSP}·${NBSP}45 min`,
    )
  })

  // Was: with no length, the whole details line of a sermon card was one unbreakable run, and a
  // 320px phone scrolled sideways
  it('may break before a long last part', () => {
    expect(shown(line(['Sunday, November 15, 2026', 'Morning Worship']))).toBe(
      `Sunday, November 15, 2026${NBSP}· Morning Worship`,
    )
    // Its words read through elements, as the card's service link has them
    const { container } = render(
      createElement(
        'p',
        null,
        ...dotted([
          'Isaiah 53',
          createElement('a', { href: '/', key: 'series' }, 'The Gospel of John'),
        ]),
      ),
    )
    expect(shown(container.querySelector('p')!)).toBe(`Isaiah 53${NBSP}· The Gospel of John`)
  })

  it('leaves out empty parts', () => {
    expect(shown(line(['Sunday, October 25, 2026', '', '45 min']))).toBe(
      `Sunday, October 25, 2026${NBSP}·${NBSP}45 min`,
    )
  })

  // Was: the dot and the spaces around it were hidden together, so the parts ran together
  it('is heard with a comma between the parts, not the dot', () => {
    expect(heard(line(['Sunday, October 25, 2026', 'Evening Worship', '45 min']))).toBe(
      'Sunday, October 25, 2026, Evening Worship, 45 min',
    )
    // The same dot on its own, as the time left uses it
    const { container } = render(
      createElement('p', null, '18 min left', createElement(Dot, { keepWithNext: true }), 'Resume'),
    )
    expect(heard(container.querySelector('p')!)).toBe('18 min left, Resume')
    expect(shown(container.querySelector('p')!)).toBe(`18 min left${NBSP}·${NBSP}Resume`)
  })

  // Was: "17 sermonsmost recent December 6, 2026", on the series and speaker lists and in the
  // site search
  it('reads apart how many sermons there are and when the latest was', () => {
    render(
      createElement(SermonIndexList, {
        entries: [
          {
            href: '/sermons/series/isaiah',
            name: 'Isaiah',
            count: 17,
            latest: '2026-12-06T16:00:00.000Z',
          },
        ],
      }),
    )
    const details = screen.getByRole('listitem').querySelector('p')!
    expect(heard(details)).toBe('17 sermons, most recent December 6, 2026')
  })
})

describe('a sermon card’s details', () => {
  afterEach(cleanup)

  const sermon = {
    id: 1,
    title: 'The Suffering Servant',
    slug: '2026-12-06-the-suffering-servant',
    date: '2026-12-06T16:00:00.000Z',
    service: 'morning',
    speaker: { id: 2, name: 'William Brown', slug: 'william-brown' },
    series: { id: 3, title: 'Isaiah', slug: 'isaiah' },
    passageLabel: 'Isaiah 53',
    audio: {
      id: 4,
      publicId: '4f1c2b3a-1111-4222-8333-944455556666',
      filename: 'servant.mp3',
      duration: 2580,
    },
  } as SermonListItem

  // Was: the same color as the words around them, and underlined only under the mouse
  it('underlines the links among its words', () => {
    render(createElement(SermonCard, { sermon }))
    for (const name of ['Morning Worship', 'Isaiah']) {
      const link = screen.getByRole('link', { name })
      expect(link.className.split(' '), name).toEqual(
        expect.arrayContaining(['underline', 'hover:no-underline']),
      )
    }
  })

  it('is heard a part at a time', () => {
    render(createElement(SermonCard, { sermon }))
    const [when, about] = [...document.querySelectorAll('[data-sermon-card] p')].slice(1)
    expect(heard(when)).toBe('Sunday, December 6, 2026, Morning Worship, 43 min')
    expect(heard(about)).toBe('Isaiah 53, Isaiah')
  })

  // Was: with no service on the card, an unbreakable date kept with "1 hr 15 min" scrolled a
  // 320px phone sideways
  it('lets the date wrap, as a short last part is kept with it', () => {
    render(createElement(SermonCard, { sermon, hide: 'service' }))
    const date = document.querySelector('[data-sermon-card] time')!
    expect(date.closest('.whitespace-nowrap')).toBeNull()
  })

  // "18 min left · Resume" kept with the service before it was wider than a 320px phone's card
  it('may break before the time left once it offers Resume', () => {
    localStorage.setItem(
      'cbc-sermon-progress',
      JSON.stringify({
        v: 1,
        s: [[sermon.audio && (sermon.audio as SermonAudio).publicId, 1500, 2580]],
      }),
    )
    render(createElement(SermonCard, { sermon }))
    // As when another tab saves it, which the card hears once it's on the page
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'cbc-sermon-progress' }))
    })
    const resume = screen.getByText('Resume')
    expect(resume.parentElement!.previousElementSibling?.tagName).toBe('WBR')
    localStorage.clear()
  })
})
