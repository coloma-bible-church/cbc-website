import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { ContactDetails } from '@/ContactPage/components/ContactDetails'
import { ContactHero } from '@/ContactPage/components/ContactHero'
import type { ContactContent } from '@/ContactPage/types'

afterEach(cleanup)

const facts: ContactContent['facts'] = {
  addressLines: ['211 Wilson St', 'Coloma, MI 49038'],
  directionsUrl: 'https://www.google.com/maps/search/?api=1&query=x',
  phone: '(269) 468-3411',
  telHref: 'tel:+12694683411',
  email: 'info@colomabible.org',
  services: [{ name: 'Sunday School', day: 'Sunday', time: '9:45 am' }],
}

const details = (overrides: Partial<Parameters<typeof ContactDetails>[0]> = {}) =>
  render(
    createElement(ContactDetails, { intro: ['Hello.'], note: ['Call us.'], facts, ...overrides }),
  )

describe('ContactHero', () => {
  it('has the one h1 and no links', () => {
    render(
      createElement(ContactHero, {
        hero: {
          heading: 'Contact Us',
          photo: { image: { src: '/t.jpg', width: 1200, height: 900 }, alt: '' },
        },
      }),
    )
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Contact Us')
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
    expect(screen.getByText('Sunday School')).toBeTruthy()
    expect(screen.getByText('Sunday, 9:45 am')).toBeTruthy()
  })

  it('has a lazy, titled map, and the note in its own box', () => {
    const { container } = details()
    const map = container.querySelector('iframe')!
    expect(map.getAttribute('loading')).toBe('lazy')
    expect(map.getAttribute('title')).toMatch(/Map of Coloma Bible Church/)
    expect(map.getAttribute('src')).toMatch(/^https:\/\/www\.google\.com\/maps\/embed/)
    expect(screen.getByRole('complementary', { name: 'Note' }).textContent).toBe('Call us.')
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
    expect(screen.queryByRole('complementary')).toBeNull()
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
