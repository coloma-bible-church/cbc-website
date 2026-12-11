import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { HeaderClient } from '@/Header/Component.client'
import { Header as HeaderConfig } from '@/Header/config'
import { isCurrentPage, navLinks } from '@/Header/navLinks'
import type { Header, Page } from '@/payload-types'

// The header asks Next.js' router which page it's on, and the router isn't running here
const navigation = vi.hoisted(() => ({ pathname: '/sermons/grace-alone' }))
vi.mock('next/navigation', () => ({ usePathname: () => navigation.pathname }))

// A published page, as a link's reference has it once filled in
const page = (slug: string) => ({ id: slug.length, slug, title: slug }) as unknown as Page

/** The Header global as the site reads it */
const header: Pick<Header, 'navItems'> = {
  navItems: [
    { link: { type: 'custom', url: '/about', label: 'About Us' } },
    {
      link: {
        type: 'reference',
        label: 'Sermons',
        reference: { relationTo: 'pages', value: page('sermons') },
      },
    },
    { link: { type: 'custom', url: '/resources', label: 'Resources' } },
    // A page that isn't published comes as its id alone, and can't be linked to
    { link: { type: 'reference', label: 'Draft', reference: { relationTo: 'pages', value: 9 } } },
    {
      link: {
        type: 'custom',
        url: 'https://calendar.google.com/calendar/embed?src=church',
        label: 'Events',
        newTab: true,
      },
    },
    { link: { type: 'custom', url: '/contact', label: 'Contact' } },
    { link: { type: 'custom', url: '/empty', label: '   ' } },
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

  it('send a link to the Home page to the front page', () => {
    const home = { relationTo: 'pages' as const, value: page('home') }
    expect(navLinks([{ link: { type: 'reference', label: 'Home', reference: home } }])).toEqual([
      { href: '/', label: 'Home', newTab: false },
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
