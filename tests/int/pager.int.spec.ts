import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { BulletinPagination } from '@/components/Bulletins/BulletinPagination'
import { PeriodNav } from '@/components/Events/PeriodNav'
import { numberedPages, Pager, PAGER_BUTTON_CLASS } from '@/components/Pager'
import { SermonPagination } from '@/components/Sermons/SermonPagination'
import { buttonVariants } from '@/components/ui/button'

afterEach(cleanup)

const page = (n: number) => `/list?page=${n}`

/** The nav's children: a link's rel and words, the "Page X of Y" in the middle, or a gap */
const parts = (nav: Element) =>
  [...nav.children].map((child) =>
    child.tagName === 'A'
      ? `${child.getAttribute('rel')}: ${child.textContent}`
      : child.tagName === 'P'
        ? `status: ${child.textContent}`
        : child.getAttribute('aria-hidden') === 'true'
          ? 'gap'
          : child.outerHTML,
  )

describe('Pager', () => {
  it('keeps "Page X of Y" in the middle column, whichever link is missing', () => {
    for (const props of [
      { previous: { href: page(1), label: 'Previous' }, next: { href: page(3), label: 'Next' } },
      { next: { href: page(2), label: 'Next' } },
      { previous: { href: page(2), label: 'Previous' } },
    ]) {
      cleanup()
      render(createElement(Pager, { label: 'Pages of things', status: 'Page 2 of 3', ...props }))
      const nav = screen.getByRole('navigation', { name: 'Pages of things' })
      expect(nav.className).toContain('grid-cols-[1fr_auto_1fr]')
      const status = nav.querySelector('p')!
      expect(status.className).toContain('col-start-2')
      expect(status.className).toContain('text-base')
      expect(nav.children).toHaveLength(3)
      expect([...nav.children].indexOf(status)).toBe(1)
    }
  })

  it('holds a missing link’s place with a gap screen readers skip', () => {
    render(createElement(Pager, { label: 'Months', next: { href: page(2), label: 'Next' } }))
    const nav = screen.getByRole('navigation', { name: 'Months' })
    expect(parts(nav)).toEqual(['gap', 'next: Next'])
    expect(screen.getByRole('link').getAttribute('href')).toBe('/list?page=2')

    cleanup()
    render(
      createElement(Pager, {
        label: 'Months',
        previous: { href: page(1), label: 'Previous' },
        status: 'Page 2 of 2',
      }),
    )
    expect(parts(screen.getByRole('navigation'))).toEqual([
      'prev: Previous',
      'status: Page 2 of 2',
      'gap',
    ])
  })

  it('lets the links wrap without "Page X of Y", for long month names on a phone', () => {
    render(
      createElement(Pager, {
        label: 'Months',
        next: { href: '/events/2026/11', label: 'November 2026' },
        previous: { href: '/events/2026/09', label: 'September 2026' },
      }),
    )
    const nav = screen.getByRole('navigation', { name: 'Months' })
    expect(nav.className).toContain('flex-wrap')
    expect(nav.className).not.toContain('grid')
  })

  it('is nothing with nowhere to go', () => {
    const { container } = render(createElement(Pager, { label: 'Months', status: 'Page 1 of 1' }))
    expect(container.innerHTML).toBe('')
  })

  it('has the same buttons on every list', () => {
    render(createElement(SermonPagination, { page: 2, query: { page: 2 }, totalPages: 3 }))
    render(createElement(BulletinPagination, { page: 2, totalPages: 3 }))
    render(
      createElement(PeriodNav, {
        label: 'Months',
        next: { href: '/events/2027/02', label: 'February 2027' },
        previous: { href: '/events/2026/12', label: 'December 2026' },
      }),
    )
    const navs = screen.getAllByRole('navigation')
    expect(navs.map((nav) => nav.getAttribute('aria-label'))).toEqual([
      'Pages of sermons',
      'Pages of bulletins',
      'Months',
    ])
    for (const rel of ['prev', 'next']) {
      const classes = navs.map((nav) => nav.querySelector(`a[rel="${rel}"]`)!.className)
      expect(new Set(classes).size, rel).toBe(1)
      // The white button for a light band, with a hairline that darkens on hover, and 44px tall
      // on a phone
      for (const name of ['border-navy/15', 'hover:border-navy/40', 'min-h-11', 'bg-white']) {
        expect(classes[0].split(' '), name).toContain(name)
      }
      expect(classes[0].split(' ')).toEqual(
        expect.arrayContaining(buttonVariants({ variant: 'white', size: 'clear' }).split(' ')),
      )
      // 12px each side, in place of the wider padding the button gives one with an icon
      expect(classes[0].split(' ')).toContain('has-[>svg]:px-3')
      expect(classes[0]).not.toContain('has-[>svg]:px-4')
    }
  })

  it('takes its edge from the white button, which the light button for dark bands doesn’t have', () => {
    // The hairline and its hover are the white variant's, not the pager's own
    expect(PAGER_BUTTON_CLASS).not.toContain('border')
    expect(buttonVariants({ variant: 'white' }).split(' ')).toEqual(
      expect.arrayContaining(['border', 'border-navy/15', 'bg-white', 'hover:border-navy/40']),
    )
    // The light button sits on navy and orange bands, where a navy hairline would be a dark rim
    expect(buttonVariants({ variant: 'light' })).not.toContain('border')
  })
})

describe('numberedPages', () => {
  it('links the pages before and after, and says which page this is', () => {
    expect(numberedPages(2, 3, page)).toEqual({
      previous: { href: '/list?page=1', label: 'Previous' },
      next: { href: '/list?page=3', label: 'Next' },
      status: 'Page 2 of 3',
    })
  })

  it('leaves out the link past either end', () => {
    expect(numberedPages(1, 3, page)).toEqual({
      previous: undefined,
      next: { href: '/list?page=2', label: 'Next' },
      status: 'Page 1 of 3',
    })
    expect(numberedPages(3, 3, page, { previous: 'Newer', next: 'Older' })).toEqual({
      previous: { href: '/list?page=2', label: 'Newer' },
      next: undefined,
      status: 'Page 3 of 3',
    })
  })

  it('goes back to the last page from one past the end, without a "Page X of Y"', () => {
    expect(numberedPages(7, 3, page)).toEqual({
      previous: { href: '/list?page=3', label: 'Previous' },
      next: undefined,
      status: undefined,
    })
    // Nothing to go back to when the list is empty
    expect(numberedPages(2, 0, page)).toEqual({
      previous: undefined,
      next: undefined,
      status: undefined,
    })
  })
})

describe('BulletinPagination', () => {
  it('steps to newer and older bulletins, as the sermon list’s pager looks', () => {
    render(createElement(BulletinPagination, { page: 2, totalPages: 3 }))
    const nav = screen.getByRole('navigation', { name: 'Pages of bulletins' })
    expect(parts(nav)).toEqual(['prev: Newer', 'status: Page 2 of 3', 'next: Older'])
    expect([...nav.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      '/bulletins',
      '/bulletins?page=3',
    ])
    // The sermon list's "Page X of Y": not small and gray
    expect(nav.querySelector('p')!.className).not.toContain('text-muted-foreground')
  })

  it('is nothing for one page of bulletins', () => {
    const { container } = render(createElement(BulletinPagination, { page: 1, totalPages: 1 }))
    expect(container.innerHTML).toBe('')
  })
})
