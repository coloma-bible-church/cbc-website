import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createLiveSearch, LIVE_SEARCH_DELAY, searchKey } from '@/components/Sermons/liveSearch'
import { LiveResults, LiveSearchProvider } from '@/components/Sermons/LiveResults'
import { SermonFilters } from '@/components/Sermons/SermonFilters'
import { parseSermonQuery, sermonListPath, type SermonFacets } from '@/sermons/queries'

const router = vi.hoisted(() => ({ push: vi.fn(), replace: vi.fn() }))
vi.mock('next/navigation', () => ({ useRouter: () => router }))

describe('the timing of a live search', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  const make = (current = '/sermons') => {
    const navigate = vi.fn()
    return { navigate, search: createLiveSearch({ current, navigate }) }
  }

  it('waits for a pause in typing, then asks for the latest text', () => {
    const { navigate, search } = make()
    let text = 'g'
    search.change(() => `/sermons?q=${text}`, false)
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY - 50)
    text = 'gr'
    search.change(() => `/sermons?q=${text}`, false)
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY - 50)
    expect(navigate).not.toHaveBeenCalled()
    vi.advanceTimersByTime(50)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/sermons?q=gr')
  })

  it('updates at once for the other fields, dropping a wait for typing', () => {
    const { navigate, search } = make()
    search.change(() => '/sermons?q=gr', false)
    search.change(() => '/sermons?q=gr&year=2024', true)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/sermons?q=gr&year=2024')
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY * 2)
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('does nothing when the address is the one already asked for', () => {
    const { navigate, search } = make('/sermons?q=grace')
    search.change(() => '/sermons?q=grace', false)
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY)
    search.change(() => '/sermons?q=grace', true)
    expect(navigate).not.toHaveBeenCalled()
    // Not even when typed text is deleted again within the pause
    search.change(() => '/sermons?q=grace', false)
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY)
    search.change(() => '/sermons?q=grace+x', true)
    search.change(() => '/sermons?q=grace+x', true)
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('compares searches, not addresses: field order, spaces and the page do not count', () => {
    expect(searchKey('/sermons?q=a++b&book=John')).toBe(
      searchKey('/sermons?book=John&q=a b&page=2'),
    )
    expect(searchKey('/sermons?q=&speaker=pat')).toBe(searchKey('/sermons?speaker=pat'))
    expect(searchKey('/sermons?q=a')).not.toBe(searchKey('/sermons?q=b'))
    const { navigate, search } = make('/sermons?book=John&speaker=pat&page=2')
    search.change(() => '/sermons?speaker=pat&book=John', false)
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY)
    search.change(() => '/sermons?speaker=pat&book=John', true)
    expect(navigate).not.toHaveBeenCalled()
    search.change(() => '/sermons?speaker=pat&book=John&year=2024', true)
    expect(navigate).toHaveBeenCalledTimes(1)
  })

  it('lets the fields follow Back during a pause in typing or an update on its way', () => {
    const { navigate, search } = make('/sermons?q=a')
    search.change(() => '/sermons?q=ab', false)
    expect(search.shown('/sermons')).toBe(false)
    search.reset()
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY)
    expect(navigate).not.toHaveBeenCalled()
    expect(search.shown('/sermons')).toBe(true)
    search.change(() => '/sermons?q=x', true)
    search.reset()
    expect(search.shown('/sermons?q=a')).toBe(true)
  })

  it('flushes for Clear, dropping a wait', () => {
    const { navigate, search } = make('/sermons?q=grace')
    search.change(() => '/sermons?q=graces', false)
    search.flush('/sermons')
    vi.advanceTimersByTime(LIVE_SEARCH_DELAY)
    expect(navigate).toHaveBeenCalledTimes(1)
    expect(navigate).toHaveBeenCalledWith('/sermons')
  })

  it("doesn't let a late answer to an earlier update overwrite the form", () => {
    const { search } = make()
    search.change(() => '/sermons?q=a', true)
    search.change(() => '/sermons?q=ab', true)
    // The answer for "a" arrives after "ab" was asked for: the fields stay as typed
    expect(search.shown('/sermons?q=a')).toBe(false)
    expect(search.shown('/sermons?q=ab')).toBe(false)
    // Then a change from outside (Back) does reset them
    expect(search.shown('/sermons')).toBe(true)
  })

  it("doesn't reset the fields while the visitor has typed since", () => {
    const { search } = make()
    search.change(() => '/sermons?q=a', true)
    search.change(() => '/sermons?q=ab', false)
    expect(search.shown('/sermons?q=a')).toBe(false)
  })

  it('resets the fields for a change from outside, and for an update that failed', () => {
    const { search } = make()
    expect(search.shown('/sermons?q=grace')).toBe(true)
    search.change(() => '/sermons?q=a', true)
    search.settled()
    expect(search.shown('/sermons')).toBe(true)
  })
})

const tally = { count: 1, latest: '2025-01-05T16:00:00.000Z' }
const facets: SermonFacets = {
  speakers: [{ id: 1, name: 'Pat', slug: 'pat', ...tally }],
  series: [{ id: 2, title: 'Romans', slug: 'romans', ...tally }],
  books: ['John', 'Rom'],
  chapters: { John: [3], Rom: [1, 8] },
  services: [{ value: 'morning', ...tally }],
  years: [2025, 2024],
}

describe('the sermon search form, live', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    router.push.mockClear()
    router.replace.mockClear()
  })

  // Without LiveSearchProvider nothing is ever "loading", as when the router's answer is slow
  const show = (params: Record<string, string> = {}, provider = false) => {
    const element = (query: Record<string, string>) => {
      const filters = createElement(SermonFilters, { facets, query: parseSermonQuery(query) })
      const results = createElement(LiveResults, null, createElement('p', null, 'results'))
      return provider ? createElement(LiveSearchProvider, null, filters, results) : filters
    }
    const view = render(element(params))
    return { rerender: (next: Record<string, string>) => view.rerender(element(next)) }
  }
  const box = () => screen.getByLabelText('Search') as HTMLInputElement

  it('replaces the address after a pause in typing, without scrolling', () => {
    show()
    fireEvent.change(box(), { target: { value: 'gra' } })
    fireEvent.change(box(), { target: { value: 'grace' } })
    expect(router.replace).not.toHaveBeenCalled()
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    expect(router.replace).toHaveBeenCalledTimes(1)
    expect(router.replace).toHaveBeenCalledWith('/sermons?q=grace', { scroll: false })
    expect(router.push).not.toHaveBeenCalled()
  })

  it('does not send a search for typed spaces in an empty box', () => {
    show()
    fireEvent.change(box(), { target: { value: '  ' } })
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('updates at once for a select or the chapter, and goes back to the first page', () => {
    show({ q: 'grace', page: '3' })
    fireEvent.change(screen.getByLabelText('Speaker'), { target: { value: 'pat' } })
    expect(router.replace).toHaveBeenLastCalledWith('/sermons?q=grace&speaker=pat', {
      scroll: false,
    })
    fireEvent.change(screen.getByLabelText('Book of the Bible'), { target: { value: 'Rom' } })
    fireEvent.change(screen.getByLabelText('Chapter'), { target: { value: '8' } })
    expect(router.replace).toHaveBeenLastCalledWith(
      '/sermons?q=grace&speaker=pat&book=Rom&chapter=8',
      { scroll: false },
    )
    expect(router.replace).toHaveBeenCalledTimes(3)
  })

  it('does not send a typed space on a page reached by a shared link', () => {
    show({ book: 'John', speaker: 'pat', page: '2' })
    fireEvent.change(box(), { target: { value: ' ' } })
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    expect(router.replace).not.toHaveBeenCalled()
  })

  it('leaves the fields as they are when the page first loads', () => {
    show({ speaker: 'nobody-here', q: 'grace' })
    expect((screen.getByLabelText('Speaker') as HTMLSelectElement).value).toBe('')
    expect(box().value).toBe('grace')
    fireEvent.change(box(), { target: { value: 'graces' } })
    // A re-render with the same address does not reset what was typed
    act(() => vi.advanceTimersByTime(10))
    expect(box().value).toBe('graces')
  })

  it('shows "All" for a select whose value the address has no option for', () => {
    const view = show({ speaker: 'pat' })
    view.rerender({ speaker: 'nobody-here' })
    expect((screen.getByLabelText('Speaker') as HTMLSelectElement).value).toBe('')
  })

  it('keeps the order when the fields change', () => {
    show({ sort: 'oldest' })
    fireEvent.change(screen.getByLabelText('Year'), { target: { value: '2024' } })
    expect(router.replace).toHaveBeenCalledWith('/sermons?year=2024&sort=oldest', {
      scroll: false,
    })
  })

  it('clears every field at once', () => {
    show({ q: 'grace', speaker: 'pat', year: '2024' })
    fireEvent.change(box(), { target: { value: 'gracex' } })
    fireEvent.click(screen.getByRole('link', { name: 'Clear' }))
    expect(router.replace).toHaveBeenCalledTimes(1)
    expect(router.replace).toHaveBeenCalledWith('/sermons', { scroll: false })
    expect(box().value).toBe('')
    expect((screen.getByLabelText('Speaker') as HTMLSelectElement).value).toBe('')
    expect((screen.getByLabelText('Year') as HTMLSelectElement).value).toBe('')
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    expect(router.replace).toHaveBeenCalledTimes(1)
  })

  it('follows the address when it changes from outside, but not for its own updates', () => {
    const view = show({ q: 'grace' })
    fireEvent.change(box(), { target: { value: 'graces' } })
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    // The server's answer to it, then a late answer to an earlier update
    view.rerender({ q: 'grace', speaker: 'pat' })
    expect(box().value).toBe('graces')
    expect((screen.getByLabelText('Speaker') as HTMLSelectElement).value).toBe('')
    view.rerender({ q: 'graces' })
    expect(box().value).toBe('graces')
    // Back
    view.rerender({ q: 'faith', speaker: 'pat' })
    expect(box().value).toBe('faith')
    expect((screen.getByLabelText('Speaker') as HTMLSelectElement).value).toBe('pat')
  })

  it('marks the results busy while an update loads, and the address is what the page shows', () => {
    expect(sermonListPath(parseSermonQuery({ q: 'a', page: '2' }), 2)).toBe('/sermons?q=a&page=2')
    show({}, true)
    const busy = screen.getByText('results').parentElement
    expect(busy?.getAttribute('aria-busy')).toBe('false')
    // The count's live region would sit outside it, on the page
    expect(busy?.querySelector('[role="status"]')).toBeNull()
  })

  it('still sends the Search button as a navigation', () => {
    show()
    fireEvent.change(box(), { target: { value: 'grace' } })
    fireEvent.click(screen.getByRole('button', { name: 'Search' }))
    expect(router.push).toHaveBeenCalledWith('/sermons?q=grace', { scroll: false })
    act(() => vi.advanceTimersByTime(LIVE_SEARCH_DELAY))
    expect(router.replace).not.toHaveBeenCalled()
  })
})
