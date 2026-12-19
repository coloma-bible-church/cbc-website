import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Pager } from '@/components/Pager'
import { SermonFilters } from '@/components/Sermons/SermonFilters'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { buttonVariants } from '@/components/ui/button'
import { parseSermonQuery, type SermonFacets } from '@/sermons/queries'

// The form navigates with Next.js' router, which isn't running here
const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

const tally = { count: 1, latest: '2025-01-05T16:00:00.000Z' }
const facets: SermonFacets = {
  speakers: [{ id: 1, name: 'Pat', slug: 'pat', ...tally }],
  series: [{ id: 2, title: 'Romans', slug: 'romans', ...tally }],
  books: ['John', 'Rom'],
  chapters: { John: [3], Rom: [1, 8] },
  services: [{ value: 'morning', ...tally }],
  years: [2025, 2024],
}

/** Submits the sermon search as it's filled in, and returns where it went */
function search(params: Record<string, string> = {}, fill: Record<string, string> = {}) {
  render(createElement(SermonFilters, { facets, query: parseSermonQuery(params) }))
  for (const [label, value] of Object.entries(fill)) {
    fireEvent.change(screen.getByLabelText(label), { target: { value } })
  }
  fireEvent.click(screen.getByRole('button', { name: 'Search' }))
  expect(router.push).toHaveBeenCalledTimes(1)
  return router.push.mock.calls[0][0] as string
}

describe('the sermon search form', () => {
  afterEach(() => {
    cleanup()
    router.push.mockClear()
  })

  it('goes to the plain list when nothing is filled in', () => {
    expect(search()).toBe('/sermons')
  })

  it('leaves the empty fields out of the address', () => {
    expect(search({}, { Search: '  John 3:16 ', Speaker: 'pat', Year: '2024' })).toBe(
      '/sermons?q=John+3%3A16&speaker=pat&year=2024',
    )
  })

  it('keeps what an earlier search filled in, unless it was cleared', () => {
    const params = { q: 'grace', series: 'romans', book: 'Rom', chapter: '8' }
    expect(search(params)).toBe('/sermons?q=grace&series=romans&book=Rom&chapter=8')
    cleanup()
    router.push.mockClear()
    expect(search(params, { Search: '', Chapter: '' })).toBe('/sermons?series=romans&book=Rom')
  })

  it('keeps the order of the list it was sent from', () => {
    expect(search({ sort: 'oldest' }, { Speaker: 'pat' })).toBe('/sermons?speaker=pat&sort=oldest')
    cleanup()
    router.push.mockClear()
    expect(search({}, { Speaker: 'pat' })).toBe('/sermons?speaker=pat')
  })
})

describe('the folding filters on a phone', () => {
  afterEach(cleanup)

  const toggle = () => screen.getByRole('button', { name: /Filter sermons/ })
  const show = (params: Record<string, string> = {}) =>
    render(createElement(SermonFilters, { facets, query: parseSermonQuery(params) }))

  it('starts closed when no filter is on, and says nothing about filters', () => {
    show({ q: 'grace' })
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(toggle().getAttribute('aria-controls')).toBe('sermon-filter-panel')
    expect(document.getElementById('sermon-filter-panel')?.className).toContain('max-lg:hidden')
    expect(screen.queryByText(/filters? on/)).toBeNull()
  })

  it('starts open when a filter is on', () => {
    show({ speaker: 'pat', year: '2024' })
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(document.getElementById('sermon-filter-panel')?.className).not.toContain('max-lg:hidden')
  })

  it('opens and closes, counting the filters that are on when closed', () => {
    show({ speaker: 'pat', year: '2024' })
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByText('2 filters on')).toBeTruthy()
    fireEvent.click(toggle())
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(screen.queryByText(/filters? on/)).toBeNull()
  })
})

// The dropdowns draw Josh's chevron (appearance-none), so the browser's own arrow and its inner
// padding are gone; their words line up with the text boxes' beside them
describe('the fields’ words', () => {
  afterEach(cleanup)

  const classes = (label: string) => screen.getByLabelText(label).className.split(' ')
  const show = () =>
    render(createElement(SermonFilters, { facets, query: parseSermonQuery({ speaker: 'pat' }) }))

  it('start 13px in, in the dropdowns as in the text boxes', () => {
    show()
    for (const label of [
      'Search',
      'Chapter',
      'Series',
      'Speaker',
      'Service',
      'Book of the Bible',
      'Year',
    ]) {
      expect(classes(label)).toContain('border')
    }
    for (const label of ['Chapter', 'Series', 'Speaker', 'Service', 'Book of the Bible', 'Year']) {
      expect(classes(label)).toContain('px-3')
    }
  })

  // A text box centers its words by the font's own height, whatever the line height. With the
  // fields' 20px line height, the Book and Year dropdowns' words drew a pixel above the Chapter
  // box's in the 30px row on a computer. And in the 28px row, py-1 left a dropdown less room than
  // its line, so it stopped centering and drew its words a pixel below the search box's.
  it('sit at the same height in the dropdowns as in the text boxes', () => {
    show()
    for (const label of ['Series', 'Speaker', 'Service', 'Book of the Bible', 'Year']) {
      expect(classes(label)).toEqual(
        expect.arrayContaining(['appearance-none', 'leading-[normal]', 'py-0']),
      )
      expect(classes(label)).not.toContain('py-1')
    }
  })

  // The text boxes' own md:text-sm made the Chapter box 14px beside the Year dropdown's 16px on a
  // tablet, and an iPad zooms in on a text box under 16px as it's typed in
  it('are 16px in every field until lg, and 14px from lg', () => {
    show()
    for (const label of ['Search', 'Chapter', 'Series', 'Year']) {
      expect(classes(label)).toEqual(expect.arrayContaining(['text-base', 'lg:text-sm']))
      expect(classes(label)).not.toContain('md:text-sm')
    }
  })
})

describe('the buttons beside the fields', () => {
  afterEach(cleanup)

  const show = () =>
    render(createElement(SermonFilters, { facets, query: parseSermonQuery({ speaker: 'pat' }) }))
  const classesOf = (element: Element) => element.className.split(' ')
  const search = () => classesOf(screen.getByRole('button', { name: 'Search' }))
  const clear = () => classesOf(screen.getByRole('link', { name: 'Clear' }))

  // The button's own 32px minimum (min-h-8) outweighed lg:h-[1.875rem], so they stood 2px taller
  // than the Book and Year dropdowns beside them
  it('are as tall as the fields from lg, and 44px on a phone', () => {
    show()
    for (const classes of [search(), clear()]) {
      expect(classes).toEqual(expect.arrayContaining(['h-11', 'lg:h-[1.875rem]', 'lg:min-h-0']))
    }
    expect(classesOf(screen.getByLabelText('Year'))).toContain('lg:h-[1.875rem]')
  })

  it('give Clear the pager’s white button, with a hairline for an edge on the light band', () => {
    show()
    expect(clear()).toEqual(
      expect.arrayContaining(buttonVariants({ variant: 'white', size: 'clear' }).split(' ')),
    )
    expect(clear()).toEqual(expect.arrayContaining(['border-navy/15', 'hover:border-navy/40']))
    render(
      createElement(Pager, {
        label: 'Pages of sermons',
        next: { href: '/sermons?page=2', label: 'Next' },
      }),
    )
    const pager = classesOf(screen.getByRole('link', { name: 'Next' }))
    for (const name of ['border', 'border-navy/15', 'bg-white', 'hover:border-navy/40']) {
      expect(pager, name).toContain(name)
    }
  })

  it('draw "Filter sermons" in the buttons’ type, with their square corners', () => {
    show()
    const toggle = classesOf(screen.getByRole('button', { name: /Filter sermons/ }))
    expect(toggle).toEqual(
      expect.arrayContaining([
        'text-button',
        'font-heading',
        'font-semibold',
        'h-11',
        'border-navy',
      ]),
    )
    expect(toggle.filter((name) => name.startsWith('rounded'))).toEqual([])
  })
})

// iOS zooms in on a text box under 16px when it's typed in, on an iPhone held sideways too, which
// is wider than md
describe('both search boxes', () => {
  afterEach(cleanup)

  it('are 16px until lg and 14px from there', () => {
    render(createElement(SermonFilters, { facets, query: parseSermonQuery({}) }))
    render(createElement(SiteSearchForm, {}))
    const boxes = screen.getAllByRole('searchbox')
    expect(boxes.map((box) => box.id)).toEqual(['sermon-q', 'search'])
    for (const box of boxes) {
      const classes = box.className.split(' ')
      expect(classes, box.id).toEqual(expect.arrayContaining(['text-base', 'lg:text-sm']))
      expect(
        classes.filter((name) => /^(sm|md):text-/.test(name)),
        box.id,
      ).toEqual([])
    }
  })
})
