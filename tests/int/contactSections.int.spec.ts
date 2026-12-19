import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ContactDetails } from '@/ContactPage/components/ContactDetails'
import { ContactHero } from '@/ContactPage/components/ContactHero'
import type { ContactContent } from '@/ContactPage/types'
import { FakeIntersectionObserver } from '../helpers/fakeIntersectionObserver'
import { seenText } from '../helpers/seenText'

beforeEach(() => {
  FakeIntersectionObserver.made = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const facts: ContactContent['facts'] = {
  addressLines: ['211 Wilson St', 'Coloma, MI 49038'],
  directionsUrl: 'https://www.google.com/maps/search/?api=1&query=x',
  phone: '(269) 468-3411',
  telHref: 'tel:+12694683411',
  email: 'info@colomabible.org',
  services: [
    { title: 'Sunday School', when: 'Sun\u00a09:45\u00a0am' },
    { title: 'Morning Worship', when: 'Sun\u00a011:00\u00a0am' },
  ],
}

/** The section, scrolled through, so its map has loaded (tests/int/churchMap.int.spec.ts) */
const details = (overrides: Partial<Parameters<typeof ContactDetails>[0]> = {}) => {
  const rendered = render(
    createElement(ContactDetails, { intro: ['Hello.'], note: ['Call us.'], facts, ...overrides }),
  )
  FakeIntersectionObserver.scrollThrough()
  return rendered
}

describe('ContactHero', () => {
  it('has the one h1 and no links', () => {
    render(
      createElement(ContactHero, {
        hero: {
          heading: 'Contact',
          photo: { image: { src: '/t.jpg', width: 1200, height: 900 }, alt: '' },
        },
      }),
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Contact')
    expect(screen.queryAllByRole('link')).toHaveLength(0)
  })
})

describe('ContactDetails', () => {
  it('links the address to directions, the phone to a call and the email to a message', () => {
    const { container } = details()
    expect(screen.getByRole('link', { name: /Get directions/ }).getAttribute('href')).toContain(
      'google.com/maps',
    )
    expect(screen.getByRole('link', { name: '(269) 468-3411' }).getAttribute('href')).toBe(
      'tel:+12694683411',
    )
    expect(screen.getByRole('link', { name: 'info@colomabible.org' }).getAttribute('href')).toBe(
      'mailto:info@colomabible.org',
    )
    expect(within(container.querySelector('address')!).getByText('211 Wilson St')).toBeTruthy()
  })

  it('lists the services under “Join us”, one to a line, as the home page’s Service Times does', () => {
    details()
    const joinUs = screen.getByText('Join us').closest('div')!
    const lines = within(joinUs)
      .getAllByRole('listitem')
      .map((li) => seenText(li).replace(/\u00a0/g, ' '))
    expect(lines).toEqual(['Sunday School · Sun 9:45 am', 'Morning Worship · Sun 11:00 am'])
  })

  it('has a lazy map named with the address, and the note in its own box', () => {
    const { container } = details()
    const map = container.querySelector('iframe')!
    expect(map.getAttribute('loading')).toBe('lazy')
    expect(map.getAttribute('title')).toBe(
      'Map of Coloma Bible Church, 211 Wilson St, Coloma, MI 49038',
    )
    expect(map.getAttribute('src')).toMatch(/^https:\/\/www\.google\.com\/maps\/embed/)
    expect(screen.getByTestId('contact-note').textContent).toBe('Call us.')
  })

  // globals.css hides the footer's map on a page with one marked data-page-map
  it('marks its map as the page’s own, so the footer leaves its map out', () => {
    const { container } = details()
    const box = container.querySelector('[data-page-map]')
    expect(box?.querySelector('iframe')).toBeTruthy()
    expect(box?.classList).toContain('aspect-[4/3]')
    expect(box?.classList).toContain('lg:min-h-[min(28rem,var(--below-header-height))]')
  })

  it('leaves out what is empty: no note box, no phone, no map without an address', () => {
    const { container } = details({
      note: [],
      facts: {
        ...facts,
        addressLines: [],
        directionsUrl: null,
        phone: '',
        telHref: null,
        services: [],
      },
    })
    expect(screen.queryByTestId('contact-note')).toBeNull()
    expect(container.querySelector('iframe')).toBeNull()
    expect(screen.queryByText('Call us')).toBeNull()
    expect(screen.queryByText('Visit us')).toBeNull()
    expect(screen.queryByText('Join us')).toBeNull()
  })

  it('shows an unusual phone number as text, not a link', () => {
    details({ facts: { ...facts, phone: 'ask at the door', telHref: null } })
    expect(screen.getByText('ask at the door').closest('a')).toBeNull()
  })
})
