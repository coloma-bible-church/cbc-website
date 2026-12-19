import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { LOOKUP_DELAY_MS, PossibleDuplicates } from '@/collections/Sermons/PossibleDuplicates'
import type { PossibleDuplicate } from '@/sermons/duplicates'

// The admin around the note: a saved sermon's editor, its fields as Payload's form keeps them
const editor = vi.hoisted(() => ({
  fields: {} as Record<string, { value: unknown; disableFormData?: boolean }>,
}))
vi.mock('@payloadcms/ui', () => ({
  useDocumentInfo: () => ({ id: 7 }),
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' }, serverURL: 'https://example.test' },
  }),
  useAllFormFields: () => [editor.fields, () => {}],
}))

const shepherd = {
  title: { value: 'The Lord Is My Shepherd' },
  date: { value: '2025-08-10T15:00:00.000Z' },
  audio: { value: 12 },
  passages: { value: 1, disableFormData: true },
  'passages.0.book': { value: 'Ps' },
  'passages.0.startChapter': { value: 23 },
  outline: { value: null },
}

const continued: PossibleDuplicate = {
  id: 9,
  title: 'The LORD is my shepherd, continued',
  date: '2025-08-13T22:00:00.000Z',
  service: 'other',
  published: false,
  reasons: ['title', 'same-passage'],
}

describe('the possible-duplicates note', () => {
  let found: PossibleDuplicate[]
  const lookups = vi.fn<(url: string, init: RequestInit) => Promise<Partial<Response>>>(
    async () => ({ ok: true, json: async () => ({ duplicates: found }) }),
  )

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', lookups)
    editor.fields = { ...shepherd }
    found = [continued]
  })

  afterEach(() => {
    cleanup()
    vi.useRealTimers()
    vi.unstubAllGlobals()
    lookups.mockClear()
  })

  const pause = () => act(() => vi.advanceTimersByTimeAsync(LOOKUP_DELAY_MS))

  it('looks up what the editor has entered once typing pauses, and links to each sermon', async () => {
    editor.fields = { ...editor.fields, title: { value: 'The Lord' } }
    const { container, rerender } = render(createElement(PossibleDuplicates))
    // The rest of the title typed a little at a time
    for (const title of ['The Lord Is My', 'The Lord Is My Shepherd!']) {
      await act(() => vi.advanceTimersByTimeAsync(LOOKUP_DELAY_MS / 2))
      editor.fields = { ...editor.fields, title: { value: title } }
      rerender(createElement(PossibleDuplicates))
    }
    expect(lookups).not.toHaveBeenCalled()
    expect(container.textContent).toBe('')

    await pause()
    expect(lookups).toHaveBeenCalledTimes(1)
    const [url, init] = lookups.mock.calls[0]
    expect(url).toBe('https://example.test/api/sermons/possible-duplicates')
    expect(init).toMatchObject({ method: 'POST', credentials: 'include' })
    expect(JSON.parse(init.body as string)).toEqual({
      id: 7,
      title: 'The Lord Is My Shepherd!',
      date: '2025-08-10T15:00:00.000Z',
      passages: [{ book: 'Ps', startChapter: 23 }],
      audio: 12,
    })

    // A heading screen readers can jump to, under the page's h1, and a count they announce
    expect(screen.getByRole('heading', { level: 2, name: 'Possible duplicates' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe('1 possible duplicate of this sermon')
    // In a new tab, keeping this sermon's unsaved changes, and the link says so
    const link = screen.getByRole('link', { name: `${continued.title} (opens in a new tab)` })
    expect(link.getAttribute('href')).toBe('/admin/collections/sermons/9')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.closest('li')?.textContent).toBe(
      `${continued.title}Wed, Aug 13, 2025 (not published): similar title, same passage`,
    )
  })

  it('shows nothing when there are none, and clears once the editor makes it different', async () => {
    found = []
    const { container, rerender } = render(createElement(PossibleDuplicates))
    // Nothing to see, but a status that stays on the page, so a screen reader hears what appears
    const status = screen.getByRole('status')
    const shown = () => container.querySelector('.possible-duplicates')
    await pause()
    expect(lookups).toHaveBeenCalledTimes(1)
    expect(shown()).toBeNull()
    expect(container.textContent).toBe('')

    found = [continued, { ...continued, id: 10, title: 'Still Waters' }]
    editor.fields = { ...editor.fields, date: { value: '2025-08-11T15:00:00.000Z' } }
    rerender(createElement(PossibleDuplicates))
    await pause()
    expect(screen.getAllByRole('link')).toHaveLength(2)
    expect(screen.getByRole('status')).toBe(status)
    expect(status.textContent).toBe('2 possible duplicates of this sermon')

    found = []
    editor.fields = { ...editor.fields, title: { value: 'Green Pastures' } }
    rerender(createElement(PossibleDuplicates))
    await pause()
    expect(lookups).toHaveBeenCalledTimes(3)
    expect(shown()).toBeNull()
    expect(screen.getByRole('status')).toBe(status)
    expect(container.textContent).toBe('')
  })
})
