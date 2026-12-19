import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ChurchMap, DirectionsLink, MAP_EMBED_URL, mapTitle } from '@/components/ChurchMap'
import { NEW_TAB } from '@/components/NewTabLink'
import { ContactDetails } from '@/ContactPage/components/ContactDetails'
import { toContactFacts } from '@/ContactPage/data'
import { FooterContent } from '@/Footer/FooterContent'
import { addressLines, DEFAULT_ADDRESS, DEFAULT_PHONE, mapsUrl } from '@/SiteSettings/format'
import { FakeIntersectionObserver } from '../helpers/fakeIntersectionObserver'

const LINES = addressLines(DEFAULT_ADDRESS)

beforeEach(() => {
  FakeIntersectionObserver.made = []
  vi.stubGlobal('IntersectionObserver', FakeIntersectionObserver)
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

describe('the church map', () => {
  it('keeps its place, on the band, until it comes within 300px of the screen', () => {
    const { container } = render(
      createElement(ChurchMap, { addressLines: LINES, className: 'aspect-[4/3] w-full' }),
    )
    const box = container.firstElementChild as HTMLElement
    expect(box.classList).toContain('aspect-[4/3]')
    expect(box.classList).toContain('bg-band')
    expect(box.querySelector('iframe')).toBeNull()

    const [observer] = FakeIntersectionObserver.made
    expect(observer.observed).toEqual([box])
    expect(observer.options.rootMargin).toBe('300px')

    observer.report(false)
    expect(box.querySelector('iframe')).toBeNull()

    observer.report(true)
    const map = box.querySelector('iframe')
    expect(map?.getAttribute('src')).toBe(MAP_EMBED_URL)
    expect(map?.getAttribute('title')).toBe(
      'Map of Coloma Bible Church, 211 Wilson St, Coloma, MI 49038',
    )
    // It fills the box, so nothing moves as it arrives
    expect(map?.classList).toContain('absolute')
    expect(map?.classList).toContain('inset-0')
    expect(box.classList).toContain('relative')
    // And stays
    expect(observer.disconnected).toBe(true)
  })

  it('is in the page from the start without JavaScript, loaded lazily', () => {
    const html = renderToStaticMarkup(
      createElement(ChurchMap, { addressLines: LINES, 'data-page-map': true } as never),
    )
    expect(html).toMatch(
      /^<div class="relative max-h-below-header bg-band" data-page-map="true"><noscript><iframe /,
    )
    expect(html).toContain(`src="${MAP_EMBED_URL.replaceAll('&', '&amp;')}"`)
    expect(html).toContain('loading="lazy"')
    expect(html).toContain('title="Map of Coloma Bible Church, 211 Wilson St, Coloma, MI 49038"')
  })

  // A taller map was lined up by its bottom edge when the keyboard went to it, with its top under
  // the header (globals.css' --below-header-height)
  it('is never taller than fits below the header', () => {
    const { container } = render(
      createElement(ChurchMap, { addressLines: LINES, className: 'aspect-[4/3] w-full' }),
    )
    expect((container.firstElementChild as HTMLElement).classList).toContain('max-h-below-header')
  })

  it('keeps Google’s own controls out of the Tab order, leaving Get directions as the way', () => {
    const html = renderToStaticMarkup(createElement(ChurchMap, { addressLines: LINES }))
    expect(html).toContain('tabindex="-1"')
  })

  it('is named from Site settings’ address, not a fixed one', () => {
    expect(mapTitle(['1 Main St', 'Watervliet, MI 49098'])).toBe(
      'Map of Coloma Bible Church, 1 Main St, Watervliet, MI 49098',
    )
  })

  it('has a Get directions link that says where it goes and that it opens a new tab', () => {
    render(createElement(DirectionsLink, { href: 'https://maps.example/x', className: 'c' }))
    const link = screen.getByRole('link')
    expect(link.textContent).toBe('Get directions to Coloma Bible Church (opens in a new tab)')
    expect(link.getAttribute('href')).toBe('https://maps.example/x')
    expect(link.getAttribute('target')).toBe(NEW_TAB.target)
    expect(link.getAttribute('rel')).toBe(NEW_TAB.rel)
  })
})

describe('the footer’s and the Contact page’s maps', () => {
  const settings = { address: DEFAULT_ADDRESS, phone: DEFAULT_PHONE }

  const renderBoth = () => {
    const footer = render(
      createElement(FooterContent, { links: [], year: 2026, ...settings }),
    ).container
    const contact = render(
      createElement(ContactDetails, { intro: [], note: [], facts: toContactFacts(settings) }),
    ).container
    FakeIntersectionObserver.scrollThrough()
    return { footer, contact }
  }

  it('are the same map, with the same name, and the same Get directions link', () => {
    const { footer, contact } = renderBoth()
    const [footerMap, contactMap] = [footer, contact].map((part) => part.querySelector('iframe'))
    expect(footerMap?.outerHTML).toBe(contactMap?.outerHTML)

    const directions = (part: HTMLElement) =>
      [...part.querySelectorAll('a')].find((link) => link.textContent?.startsWith('Get directions'))
    expect(directions(footer)?.textContent).toBe(directions(contact)?.textContent)
    expect(directions(footer)?.getAttribute('href')).toBe(mapsUrl(DEFAULT_ADDRESS))
    expect(directions(contact)?.getAttribute('href')).toBe(mapsUrl(DEFAULT_ADDRESS))
  })

  // The Contact page's on a laptop and the footer's on a phone on its side were taller, and when the
  // keyboard went to one, its top was under the header
  it('both fit below the header, with no minimum height that could outgrow it', () => {
    const { footer, contact } = renderBoth()
    for (const part of [footer, contact]) {
      const box = part.querySelector('iframe')?.parentElement
      expect(box?.classList).toContain('max-h-below-header')
      const minimums = [...(box?.classList ?? [])].filter((name) => name.includes('min-h-'))
      for (const name of minimums) expect(name).toContain('var(--below-header-height)')
    }
    // The Contact page's, beside the facts from lg, is at least 28rem tall where that fits
    expect(contact.querySelector('[data-page-map]')?.classList).toContain(
      'lg:min-h-[min(28rem,var(--below-header-height))]',
    )
  })

  // globals.css hides the footer's map on a page with data-page-map; the footer's own never has it
  it('mark only the Contact page’s as the page’s own map', () => {
    const { footer, contact } = renderBoth()
    expect(contact.querySelector('[data-page-map]')?.querySelector('iframe')).toBeTruthy()
    expect(footer.querySelector('[data-page-map]')).toBeNull()
  })
})
