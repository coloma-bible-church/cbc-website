import { readFileSync } from 'node:fs'
import path from 'node:path'
import { cleanup, render, screen, within } from '@testing-library/react'
import type { ArrayField } from 'payload'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Footer } from '@/Footer/Component'
import { Footer as FooterConfig } from '@/Footer/config'
import { MAP_EMBED_URL } from '@/components/ChurchMap'
import { FooterContent, type FooterContentProps } from '@/Footer/FooterContent'
import { Header as HeaderConfig } from '@/Header/config'
import { revalidateHeader } from '@/Header/hooks/revalidateHeader'
import { footerLinks, HOME_LINK, navLinks, type NavLink } from '@/Header/navLinks'
import type { Header } from '@/payload-types'
import { DEFAULT_ADDRESS, DEFAULT_PHONE } from '@/SiteSettings/format'
import { FakeIntersectionObserver } from '../helpers/fakeIntersectionObserver'

// Each cached read's tags, by its key, and what it gives back, so a test can render the footer as
// the site does and see which saves expire what it read
const nextCache = vi.hoisted(() => ({
  revalidateTag: vi.fn(),
  tags: new Map<string, string[]>(),
  data: {} as Record<string, unknown>,
}))
vi.mock('next/cache', () => ({
  revalidateTag: nextCache.revalidateTag,
  unstable_cache: (_fn: unknown, keyParts: string[], options: { tags?: string[] }) => {
    // The global's slug: the key after the build's id (src/utilities/cache.ts), before the depth
    const key = keyParts[1]
    nextCache.tags.set(key, options.tags ?? [])
    return async () => nextCache.data[key]
  },
}))
// The cached reads never reach Payload here
vi.mock('@payload-config', () => ({ default: {} }))
// The page the visitor is on, for the footer's links to mark
const navigation = vi.hoisted(() => ({ pathname: null as string | null }))
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }))

/** The Header's links on a new site, as the footer shows them */
const defaultLinks = () => {
  const navItems = HeaderConfig.fields.find((f) => 'name' in f && f.name === 'navItems')
  const defaults = navItems && 'defaultValue' in navItems ? navItems.defaultValue : undefined
  return footerLinks(navLinks(defaults as Header['navItems']))
}

/** The footer, scrolled to, so its map has loaded (tests/int/churchMap.int.spec.ts) */
const renderFooter = (props: Partial<FooterContentProps> = {}) => {
  const rendered = render(
    createElement(FooterContent, {
      links: defaultLinks(),
      address: DEFAULT_ADDRESS,
      phone: DEFAULT_PHONE,
      year: 2026,
      ...props,
    }),
  )
  FakeIntersectionObserver.scrollThrough()
  return rendered
}

const linksIn = (nav: HTMLElement) =>
  within(nav)
    .getAllByRole('link')
    .map((link) => [link.textContent, link.getAttribute('href')])

const DIRECTIONS =
  'https://www.google.com/maps/search/?api=1&query=Coloma%20Bible%20Church%2C%20211%20Wilson%20St%2C%20Coloma%2C%20MI%2049038'

beforeEach(() => {
  FakeIntersectionObserver.made = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
  navigation.pathname = null
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the footer', () => {
  // The design's links, but Events as in the header's menu (the design's footer says Events Calendar)
  it('starts with Home and the header’s menu on a new site', () => {
    expect(defaultLinks().map(({ label, href }) => [label, href])).toEqual([
      ['Home', '/'],
      ['About Us', '/about'],
      ['Sermons', '/sermons'],
      ['Resources', '/resources'],
      ['Events', '/events'],
      ['Contact', '/contact'],
    ])
  })

  it('shows its links, in order', () => {
    renderFooter()
    expect(linksIn(screen.getByRole('navigation', { name: 'Footer' }))).toEqual([
      ['Home', '/'],
      ['About Us', '/about'],
      ['Sermons', '/sermons'],
      ['Resources', '/resources'],
      ['Events', '/events'],
      ['Contact', '/contact'],
    ])
  })

  // The header's own list (HeaderNav), so the two mark the page the same way
  it('marks the page the visitor is on, or a page within it, as the header does', () => {
    navigation.pathname = '/sermons/grace-alone'
    renderFooter()
    const nav = screen.getByRole('navigation', { name: 'Footer' })
    const current = within(nav)
      .getAllByRole('link')
      .filter((link) => link.getAttribute('aria-current') === 'page')
    expect(current.map((link) => link.textContent)).toEqual(['Sermons'])
    cleanup()

    navigation.pathname = '/'
    renderFooter()
    expect(
      within(screen.getByRole('navigation', { name: 'Footer' }))
        .getByRole('link', { name: 'Home' })
        .getAttribute('aria-current'),
    ).toBe('page')
  })

  // Manrope, and underlined 4px below rather than the header's Poppins 8px below
  it('keeps the footer’s own look for its links', () => {
    renderFooter()
    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(nav.className.split(' ')).toEqual(['font-semibold', 'leading-[1.5]'])
    const classes = within(nav).getByRole('link', { name: 'Home' }).className.split(' ')
    expect(classes).toEqual(
      expect.arrayContaining(['font-sans', 'min-h-6', 'underline-offset-4', 'hover:underline']),
    )
    expect(classes).not.toContain('font-heading')
    expect(classes).not.toContain('underline-offset-8')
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

  it("shows Google's map of the church, named with Site settings' address", () => {
    renderFooter()
    const map = screen.getByRole('contentinfo').querySelector('iframe')
    expect(map?.getAttribute('src')).toBe(MAP_EMBED_URL)
    expect(map?.getAttribute('src')).toMatch(/^https:\/\/www\.google\.com\/maps\/embed\?pb=/)
    expect(map?.getAttribute('title')).toBe(
      'Map of Coloma Bible Church, 211 Wilson St, Coloma, MI 49038',
    )
    expect(map?.getAttribute('loading')).toBe('lazy')

    cleanup()
    renderFooter({
      address: { street: '1 Main St', city: 'Watervliet', state: 'MI', zip: '49098' },
    })
    expect(screen.getByRole('contentinfo').querySelector('iframe')?.getAttribute('title')).toBe(
      'Map of Coloma Bible Church, 1 Main St, Watervliet, MI 49098',
    )
  })

  // The map keeps its place at its size until it loads, so nothing under it moves
  it('sizes the map’s box as the map was', () => {
    renderFooter()
    const box = screen.getByRole('contentinfo').querySelector('iframe')?.parentElement
    expect(box?.classList).toContain('aspect-[281/268]')
    expect(box?.classList).toContain('@4xl:h-59')
    expect(box?.classList).toContain('@4xl:w-62')
    expect(box?.parentElement?.classList).toContain('footer-map')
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

  // With the map hidden, its 15.5rem column stayed, and the address ended 271px short of the
  // footer's right edge on the Contact page, beside an empty space
  it('closes up the map’s column on a page with its own map', () => {
    renderFooter()
    const map = screen.getByRole('contentinfo').querySelector('.footer-map')
    const grid = map?.parentElement
    expect(grid?.classList).toContain('footer-grid')
    expect(grid?.classList).toContain('@4xl:grid-cols-[minmax(0,1fr)_15.5rem]')
    expect(grid?.contains(screen.getByRole('contentinfo').querySelector('address'))).toBe(true)
    const css = readFileSync(path.resolve(process.cwd(), 'src/app/(frontend)/globals.css'), 'utf8')
    expect(css).toMatch(
      /:root:has\(\[data-page-map\]\) \.footer-grid \{\s*grid-template-columns: minmax\(0, 1fr\);/,
    )
  })

  // Its bottom was 8px past the row's (-mb-2), so Get directions, the last line under the map,
  // sat between the address and the phone number, level with neither
  it('ends the address at the row’s bottom, so the phone number shares a line with Get directions', () => {
    renderFooter()
    const address = screen.getByRole('contentinfo').querySelector('address')
    expect(address?.classList).toContain('@4xl:self-end')
    expect([...(address?.classList ?? [])].filter((name) => /(^|:)-?m[by]?-/.test(name))).toEqual(
      [],
    )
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

  // On a computer the address shares the links' cell, at its bottom right. As wide as the cell, it
  // lay over the last links (Contact, with six), and a click there did nothing.
  it('keeps the address to the width of its words, clear of the links beside it', () => {
    renderFooter()
    const address = screen.getByRole('contentinfo').querySelector('address')
    expect(address?.classList).toContain('@4xl:col-start-1')
    expect(address?.classList).toContain('@4xl:justify-self-end')
  })

  // At a fixed height, the map's, six links already ran 17px past the column, and seven (Home and
  // the Header's six) 41px: on the Contact page, which hides the footer's map, the last link lay on
  // the rights line.
  it('lets the logo and links grow past the map’s height on a computer, rather than spill', () => {
    renderFooter()
    const column = screen.getByRole('navigation', { name: 'Footer' }).parentElement
    expect(column?.classList).toContain('@4xl:min-h-59')
    expect(column?.classList).not.toContain('@4xl:h-59')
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

describe("the footer's links", () => {
  const menu: NavLink[] = [
    { href: '/sermons', label: 'Sermons', newTab: false },
    {
      href: 'https://calendar.google.com/calendar/embed?src=church',
      label: 'Events',
      newTab: true,
    },
    { href: '/missions', label: 'Missions', newTab: false },
  ]

  it("are the header's, in its order and with its words, after Home", () => {
    expect(footerLinks(menu)).toEqual([HOME_LINK, ...menu])
    expect(HOME_LINK).toEqual({ href: '/', label: 'Home', newTab: false })
    expect(footerLinks([])).toEqual([HOME_LINK])
  })

  it('show Home once, where the editor put it, when the menu already goes home', () => {
    for (const href of ['/', '/?from=menu']) {
      const withHome = [...menu, { href, label: 'Start here', newTab: false }]
      expect(footerLinks(withHome)).toEqual(withHome)
    }
    // A part of the home page, or another website's home, isn't the home page itself
    for (const href of ['/#welcome', 'https://example.org/']) {
      const withPart = [...menu, { href, label: 'Welcome', newTab: false }]
      expect(footerLinks(withPart)[0]).toEqual(HOME_LINK)
    }
  })

  it("are read from the Header, not the Footer's old list, and a save of the Header changes them", async () => {
    nextCache.data = {
      header: {
        navItems: [
          { link: { url: '/about', label: 'About Us' } },
          { link: { url: '/missions', label: 'Missions', newTab: true } },
          // Half-written, so left out, as in the header
          { link: { url: '/draft', label: ' ' } },
        ],
      },
      footer: { navItems: [{ link: { url: '/old', label: 'Old footer link' } }] },
      'site-settings': { address: DEFAULT_ADDRESS, phone: DEFAULT_PHONE },
    }
    render(await Footer())
    const nav = screen.getByRole('navigation', { name: 'Footer' })
    expect(linksIn(nav)).toEqual([
      ['Home', '/'],
      ['About Us', '/about'],
      ['Missions (opens in a new tab)', '/missions'],
    ])
    expect(
      within(nav)
        .getByRole('link', { name: /Missions/ })
        .getAttribute('target'),
    ).toBe('_blank')
    expect(screen.queryByText('Old footer link')).toBeNull()
    expect(nextCache.tags.has('footer')).toBe(false)
    // Site settings still give it the address and phone number
    expect(
      within(screen.getByRole('contentinfo')).getByRole('link', { name: DEFAULT_PHONE }),
    ).toBeTruthy()

    // The header's cached copy, which the header itself reads too, is what a save of it expires
    const [tag] = nextCache.tags.get('header') ?? []
    expect(tag).toBe('global_header')
    revalidateHeader({
      doc: {},
      req: { payload: { logger: { info: vi.fn() } }, context: {} },
    } as unknown as Parameters<typeof revalidateHeader>[0])
    expect(nextCache.revalidateTag).toHaveBeenCalledWith(tag, { expire: 0 })
  })
})

describe('the Footer in the admin', () => {
  it('is hidden, with its old list, which nothing reads any more', () => {
    expect(FooterConfig.admin?.hidden).toBe(true)
    const navItems = FooterConfig.fields.find(
      (f): f is ArrayField => f.type === 'array' && f.name === 'navItems',
    )
    expect(navItems?.admin?.hidden).toBe(true)
  })

  it("points to the Header for the footer's links", () => {
    expect(String(FooterConfig.admin?.description)).toMatch(/Header/)
    expect(String(HeaderConfig.admin?.description)).toMatch(/footer/)
  })
})
