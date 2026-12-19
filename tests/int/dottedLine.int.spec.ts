import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Dot, dotted } from '@/components/Sermons/Dot'
import { SermonCard } from '@/components/Sermons/SermonCard'
import { SermonIndexList } from '@/components/Sermons/SermonIndex'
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

  it('breaks after a dot, but never before the last part', () => {
    // A space after each dot but the last, where a narrow line may break; none before a dot
    expect(shown(line(['Sunday, October 25, 2026', 'Evening service', '45 min']))).toBe(
      `Sunday, October 25, 2026${NBSP}· Evening service${NBSP}·${NBSP}45 min`,
    )
  })

  it('leaves out empty parts', () => {
    expect(shown(line(['Sunday, October 25, 2026', '', '45 min']))).toBe(
      `Sunday, October 25, 2026${NBSP}·${NBSP}45 min`,
    )
  })

  // Was: the dot and the spaces around it were hidden together, so the parts ran together
  it('is heard with a comma between the parts, not the dot', () => {
    expect(heard(line(['Sunday, October 25, 2026', 'Evening service', '45 min']))).toBe(
      'Sunday, October 25, 2026, Evening service, 45 min',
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
    for (const name of ['Morning worship', 'Isaiah']) {
      const link = screen.getByRole('link', { name })
      expect(link.className.split(' '), name).toEqual(
        expect.arrayContaining(['underline', 'hover:no-underline']),
      )
    }
  })

  it('is heard a part at a time', () => {
    render(createElement(SermonCard, { sermon }))
    const [when, about] = [...document.querySelectorAll('[data-sermon-card] p')].slice(1)
    expect(heard(when)).toBe('Sunday, December 6, 2026, Morning worship, 43 min')
    expect(heard(about)).toBe('Isaiah 53, Isaiah')
  })
})
