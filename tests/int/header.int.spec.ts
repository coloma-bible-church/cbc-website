import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import type { Field } from 'payload'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { goesToField, NAV_LINK_LABEL_MAX, siteLinkFields } from '@/fields/siteLink'
import { HeaderClient } from '@/Header/Component.client'
import { Header as HeaderConfig } from '@/Header/config'
import { DEFAULT_HEADER_LINKS, isCurrentPage, navLinks } from '@/Header/navLinks'
import { SCROLLED_KEY, scrollStateScript } from '@/Header/scrollState'
import type { Header } from '@/payload-types'

// The header asks Next.js' router which page it's on, and the router isn't running here
const navigation = vi.hoisted(() => ({ pathname: '/sermons/grace-alone' }))
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }))

/** The Header global as the site reads it */
const header: Pick<Header, 'navItems'> = {
  navItems: [
    { link: { url: '/about', label: 'About Us' } },
    { link: { url: '/sermons', label: 'Sermons' } },
    { link: { url: '/resources', label: 'Resources' } },
    // Half-written: saved before both were required, so left out
    { link: { url: '  ', label: 'Draft' } },
    {
      link: {
        url: 'https://calendar.google.com/calendar/embed?src=church',
        label: 'Events',
        newTab: true,
      },
    },
    { link: { url: '/contact', label: 'Contact' } },
    { link: { url: '/empty', label: '   ' } },
  ],
}

const links = navLinks(header.navItems)

const scrollTo = (y: number) =>
  act(() => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: y })
    window.dispatchEvent(new Event('scroll'))
  })

const renderHeader = () => render(createElement(HeaderClient, { links }))
const menuButton = () => screen.getByRole('button', { name: 'Menu' })
const linkTexts = (container: HTMLElement) =>
  within(container)
    .getAllByRole('link')
    .map((link) => link.textContent)

beforeEach(() => {
  navigation.pathname = '/sermons/grace-alone'
  Object.defineProperty(window, 'scrollY', { configurable: true, value: 0 })
})

afterEach(() => {
  cleanup()
  document.documentElement.style.overflow = ''
})

describe("the header's links", () => {
  it("are the Header global's, in its order, leaving out what can't be linked to", () => {
    expect(links).toEqual([
      { href: '/about', label: 'About Us', newTab: false },
      { href: '/sermons', label: 'Sermons', newTab: false },
      { href: '/resources', label: 'Resources', newTab: false },
      {
        href: 'https://calendar.google.com/calendar/embed?src=church',
        label: 'Events',
        newTab: true,
      },
      { href: '/contact', label: 'Contact', newTab: false },
    ])
  })

  it("start as the design's menu on a new site", () => {
    const navItems = HeaderConfig.fields.find((f) => 'name' in f && f.name === 'navItems')
    const defaults = navItems && 'defaultValue' in navItems ? navItems.defaultValue : undefined
    expect(navLinks(defaults as Header['navItems'])).toEqual(
      [
        ['About Us', '/about'],
        ['Sermons', '/sermons'],
        ['Resources', '/resources'],
        ['Events', '/events'],
        ['Contact', '/contact'],
      ].map(([label, href]) => ({ href, label, newTab: false })),
    )
  })

  // A field by its name, wherever it is among these (in a group, in a row)
  const fieldNamed = (fields: Field[], name: string): Field | undefined =>
    fields.flatMap((field) =>
      'name' in field && field.name === name
        ? [field]
        : 'fields' in field
          ? [fieldNamed(field.fields, name)].filter((f): f is Field => Boolean(f))
          : [],
    )[0]

  it('go only where a button can, in the same “Goes to” field', () => {
    const goesTo = goesToField({ width: '60%' })
    const button = fieldNamed(siteLinkFields(), 'url')
    for (const url of [fieldNamed(HeaderConfig.fields, 'url'), button]) {
      expect(url).toMatchObject({ label: 'Goes to', required: true, admin: goesTo.admin })
      expect(url && 'validate' in url ? url.validate : undefined).toBe(goesTo.validate)
    }
  })

  it('have words short enough to share the menu’s one line', () => {
    expect(fieldNamed(HeaderConfig.fields, 'label')).toMatchObject({
      required: true,
      maxLength: NAV_LINK_LABEL_MAX,
    })
    // The design's own menu fits
    for (const [label] of DEFAULT_HEADER_LINKS) {
      expect(label.length).toBeLessThanOrEqual(NAV_LINK_LABEL_MAX)
    }
  })

  it('know the page the visitor is on, and the pages within it', () => {
    expect(isCurrentPage('/sermons', '/sermons')).toBe(true)
    expect(isCurrentPage('/sermons', '/sermons/grace-alone')).toBe(true)
    expect(isCurrentPage('/sermons/', '/sermons')).toBe(true)
    expect(isCurrentPage('/sermons', '/sermons-old')).toBe(false)
    expect(isCurrentPage('/', '/about')).toBe(false)
    expect(isCurrentPage('/', '/')).toBe(true)
    expect(isCurrentPage('https://example.com/sermons', '/sermons')).toBe(false)
  })
})

describe('the header', () => {
  it('shows the links, marking the current page, with the logo going home', () => {
    renderHeader()
    const nav = screen.getByRole('navigation', { name: 'Main' })
    expect(linkTexts(nav)).toEqual([
      'About Us',
      'Sermons',
      'Resources',
      'Events (opens in a new tab)',
      'Contact',
    ])
    const current = (name: string) =>
      within(nav).getByRole('link', { name }).getAttribute('aria-current')
    expect(current('Sermons')).toBe('page')
    expect(current('About Us')).toBeNull()
    const events = within(nav).getByRole('link', { name: 'Events (opens in a new tab)' })
    expect(events.getAttribute('target')).toBe('_blank')
    expect(events.getAttribute('rel')).toBe('noopener noreferrer')

    const home = screen.getByRole('link', { name: 'Coloma Bible Church home' })
    expect(home.getAttribute('href')).toBe('/')
    // Both logos are in it, the white one for over a hero; neither is read out again
    const logos = Array.from(home.querySelectorAll('img'))
    expect(logos.map((img) => img.getAttribute('src'))).toEqual([
      '/logo/cbc-logo-navy.svg',
      '/logo/cbc-logo-white.svg',
    ])
    expect(logos.map((img) => img.getAttribute('alt'))).toEqual(['', ''])
  })

  it('turns into the frosted pill once the page scrolls, and back at the top', () => {
    renderHeader()
    const banner = screen.getByRole('banner')
    expect(banner.dataset.scrolled).toBe('false')
    expect(banner.classList.contains('site-header')).toBe(true)

    scrollTo(240)
    expect(banner.dataset.scrolled).toBe('true')
    // A few pixels isn't scrolling away from the top
    scrollTo(4)
    expect(banner.dataset.scrolled).toBe('false')
  })

  it('fades and shrinks only once the page has loaded, so a reload starts as it ends', async () => {
    renderHeader()
    const banner = screen.getByRole('banner')
    expect(banner.dataset.animate).toBeUndefined()
    await waitFor(() => expect(banner.dataset.animate).toBe('true'))
  })
})

describe('the script that sets the header before the first paint', () => {
  /** Runs the script as the page loads after the header, for a navigation of this type */
  const loadPage = (type: NavigationTimingType) => {
    vi.spyOn(performance, 'getEntriesByType').mockReturnValue([
      { type } as PerformanceNavigationTiming,
    ])
    // One page, one header: the script finds the first
    document.body.replaceChildren()
    const header = document.createElement('header')
    header.className = 'site-header'
    header.dataset.scrolled = 'false'
    document.body.append(header)
    // The browser runs it from the page's HTML, as is
    new Function(scrollStateScript)()
    return header
  }

  afterEach(() => {
    vi.restoreAllMocks()
    sessionStorage.clear()
    document.body.replaceChildren()
  })

  it('shows the pill straight away on a page that is already scrolled down', () => {
    Object.defineProperty(window, 'scrollY', { configurable: true, value: 300 })
    expect(loadPage('navigate').dataset.scrolled).toBe('true')
  })

  it('starts a reloaded page as the pill, if the visitor left it scrolled down', () => {
    sessionStorage.setItem(SCROLLED_KEY, location.href)
    expect(loadPage('reload').dataset.scrolled).toBe('true')
    expect(loadPage('back_forward').dataset.scrolled).toBe('true')
  })

  it("doesn't use a saved position on a new visit, or another page's", () => {
    sessionStorage.setItem(SCROLLED_KEY, location.href)
    expect(loadPage('navigate').dataset.scrolled).toBe('false')
    sessionStorage.setItem(SCROLLED_KEY, 'https://example.org/another-page')
    expect(loadPage('reload').dataset.scrolled).toBe('false')
  })

  it('follows the browser putting the page back, until the header takes over', () => {
    const header = loadPage('reload')
    scrollTo(500)
    expect(header.dataset.scrolled).toBe('true')
    // Once the page has loaded, React's header keeps its own look
    header.dataset.animate = 'true'
    scrollTo(0)
    expect(header.dataset.scrolled).toBe('true')
  })

  it('remembers, as the page is left, whether it was scrolled down', () => {
    loadPage('navigate')
    scrollTo(500)
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(SCROLLED_KEY)).toBe(location.href)
    scrollTo(0)
    window.dispatchEvent(new Event('pagehide'))
    expect(sessionStorage.getItem(SCROLLED_KEY)).toBeNull()
  })
})

describe('the phone menu', () => {
  it('opens from the Menu button, saying so, with the keyboard on its close button', () => {
    renderHeader()
    expect(menuButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByRole('dialog')).toBeNull()

    fireEvent.click(menuButton())
    expect(menuButton().getAttribute('aria-expanded')).toBe('true')
    const dialog = screen.getByRole('dialog', { name: 'Menu' })
    expect(menuButton().getAttribute('aria-controls')).toBe(dialog.id)
    expect(dialog.getAttribute('aria-modal')).toBe('true')
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Close menu' }))
    expect(linkTexts(dialog)).toEqual([
      '',
      'About Us',
      'Sermons',
      'Resources',
      'Events (opens in a new tab)',
      'Contact',
    ])
    expect(within(dialog).getByRole('link', { name: 'Coloma Bible Church home' })).toBeTruthy()
    // The page behind doesn't scroll while it's open
    expect(document.documentElement.style.overflow).toBe('hidden')
  })

  it('closes with Escape, putting the keyboard back on the Menu button', () => {
    renderHeader()
    fireEvent.click(menuButton())
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' })
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(menuButton().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(menuButton())
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('closes with its close button, and when a link in it is followed', () => {
    renderHeader()
    fireEvent.click(menuButton())
    fireEvent.click(screen.getByRole('button', { name: 'Close menu' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(menuButton())

    fireEvent.click(menuButton())
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('link', { name: 'Resources' }))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('closes when the page changes under it, as with the browser Back button', () => {
    const view = renderHeader()
    fireEvent.click(menuButton())
    expect(screen.getByRole('dialog')).toBeTruthy()

    navigation.pathname = '/about'
    view.rerender(createElement(HeaderClient, { links }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.documentElement.style.overflow).toBe('')
  })

  it('keeps Tab inside it, going round', () => {
    renderHeader()
    fireEvent.click(menuButton())
    const dialog = screen.getByRole('dialog')
    const close = within(dialog).getByRole('button', { name: 'Close menu' })
    const first = within(dialog).getByRole('link', { name: 'Coloma Bible Church home' })
    const last = within(dialog).getByRole('link', { name: 'Contact' })

    last.focus()
    fireEvent.keyDown(last, { key: 'Tab' })
    expect(document.activeElement).toBe(first)

    fireEvent.keyDown(first, { key: 'Tab', shiftKey: true })
    expect(document.activeElement).toBe(last)

    // Between the first and the last, Tab is left to the browser
    close.focus()
    expect(fireEvent.keyDown(close, { key: 'Tab' })).toBe(true)
  })
})
