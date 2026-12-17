import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Footer as FooterConfig } from '@/Footer/config'
import { FooterContent, MAP_EMBED_URL, type FooterContentProps } from '@/Footer/FooterContent'
import { navLinks } from '@/Header/navLinks'
import type { Footer } from '@/payload-types'
import { DEFAULT_ADDRESS, DEFAULT_PHONE } from '@/SiteSettings/format'

const defaultLinks = () => {
  const navItems = FooterConfig.fields.find((f) => 'name' in f && f.name === 'navItems')
  const defaults = navItems && 'defaultValue' in navItems ? navItems.defaultValue : undefined
  return navLinks(defaults as Footer['navItems'])
}

const renderFooter = (props: Partial<FooterContentProps> = {}) =>
  render(
    createElement(FooterContent, {
      links: defaultLinks(),
      address: DEFAULT_ADDRESS,
      phone: DEFAULT_PHONE,
      year: 2026,
      ...props,
    }),
  )

const DIRECTIONS =
  'https://www.google.com/maps/search/?api=1&query=Coloma%20Bible%20Church%2C%20211%20Wilson%20St%2C%20Coloma%2C%20MI%2049038'

afterEach(cleanup)

describe('the footer', () => {
  // The design's links, but Events as in the header's menu (the design's footer says Events Calendar)
  it('starts with the site’s own links on a new site', () => {
    expect(defaultLinks().map(({ label, href }) => [label, href])).toEqual([
      ['Home', '/'],
      ['About Us', '/about'],
      ['Sermons', '/sermons'],
      ['Resources', '/resources'],
      ['Events', '/events'],
      ['Contact', '/contact'],
    ])
  })

  it("shows the Footer global's links, in order", () => {
    renderFooter()
    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => [link.textContent, link.getAttribute('href')]),
    ).toEqual([
      ['Home', '/'],
      ['About Us', '/about'],
      ['Sermons', '/sermons'],
      ['Resources', '/resources'],
      ['Events', '/events'],
      ['Contact', '/contact'],
    ])
  })

  it('links the address to directions and the phone number to a call', () => {
    renderFooter()
    const footer = screen.getByRole('contentinfo')
    const address = within(footer).getByRole('link', { name: /211 Wilson St/ })
    expect(address.textContent).toBe(
      '211 Wilson St, Coloma, MI 49038 (directions, opens in a new tab)',
    )
    expect(address.getAttribute('href')).toBe(DIRECTIONS)
    expect(address.getAttribute('target')).toBe('_blank')

    const phone = within(footer).getByRole('link', { name: '(269) 468-3411' })
    expect(phone.getAttribute('href')).toBe('tel:+12694683411')

    const directions = within(footer).getByRole('link', { name: /Get directions/ })
    expect(directions.getAttribute('href')).toBe(DIRECTIONS)
    expect(directions.getAttribute('target')).toBe('_blank')
    expect(directions.textContent).toBe(
      'Get directions to Coloma Bible Church (opens in a new tab)',
    )
  })

  it("shows Google's map of the church, loaded lazily", () => {
    renderFooter()
    const map = screen.getByRole('contentinfo').querySelector('iframe')
    expect(map?.getAttribute('src')).toBe(MAP_EMBED_URL)
    expect(map?.getAttribute('src')).toMatch(/^https:\/\/www\.google\.com\/maps\/embed\?pb=/)
    expect(map?.getAttribute('title')).toBe('Map of Coloma Bible Church, 211 Wilson St, Coloma')
    expect(map?.getAttribute('loading')).toBe('lazy')
  })

  // On the Contact page, which has its own map, the link isn't left alone at the top right
  it('keeps the map and its link together, for a page with its own map to hide', () => {
    renderFooter()
    const footer = screen.getByRole('contentinfo')
    const box = footer.querySelector('.footer-map')
    expect(box?.querySelector('iframe')).toBeTruthy()
    expect(within(box as HTMLElement).getByRole('link', { name: /Get directions/ })).toBeTruthy()
    // The address, a directions link of its own, stays
    expect(box?.contains(footer.querySelector('address'))).toBe(false)
    const css = readFileSync(path.resolve(process.cwd(), 'src/app/(frontend)/globals.css'), 'utf8')
    expect(css).toMatch(/:root:has\(\[data-page-map\]\) \.footer-map \{\s*display: none;/)
  })

  it('has the navy logo going home, and the year', () => {
    renderFooter()
    const home = screen.getByRole('link', { name: 'Coloma Bible Church home' })
    expect(home.getAttribute('href')).toBe('/')
    expect(home.querySelector('img')?.getAttribute('src')).toBe('/logo/cbc-logo-navy.svg')
    expect(screen.getByRole('contentinfo').textContent).toContain(
      '© 2026 Coloma Bible Church. All Rights Reserved.',
    )
  })

  it('is on the light gray band', () => {
    renderFooter()
    expect(screen.getByRole('contentinfo').classList.contains('band-light-gray')).toBe(true)
  })

  it('leaves out what Site settings leaves blank, rather than showing it broken', () => {
    renderFooter({ address: null, phone: '', links: [] })
    const footer = screen.getByRole('contentinfo')
    expect(within(footer).queryByRole('navigation')).toBeNull()
    expect(footer.querySelector('address')).toBeNull()
    expect(within(footer).queryByRole('link', { name: /directions/ })).toBeNull()
    // Still the logo and the copyright
    expect(within(footer).getAllByRole('link')).toHaveLength(1)
    expect(footer.textContent).toContain('All Rights Reserved.')
  })

  it("shows a phone number it can't call as plain text, not a broken link", () => {
    renderFooter({ phone: 'Call the office' })
    expect(screen.getByText('Call the office').tagName).toBe('P')
    expect(screen.queryByRole('link', { name: 'Call the office' })).toBeNull()
  })
})
