import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { SermonFilters } from '@/components/Sermons/SermonFilters'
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
