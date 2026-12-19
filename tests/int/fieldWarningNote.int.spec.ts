// The warning under a field in the admin (src/fields/FieldWarning.tsx): a sermon's or hymn's date
// after today, and a hero photo that doesn't suit the wide band at the top of a page
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FieldWarning, FutureDateWarning, WidePhotoWarning } from '@/fields/FieldWarning'
import { FUTURE_SERMON_WARNING } from '@/fields/warnings'
import { addDays, localDate } from '@/utilities/churchTime'

// The form around the field: its values as Payload's form keeps them
const form = vi.hoisted(() => ({ fields: {} as Record<string, { value: unknown }> }))
vi.mock('@payloadcms/ui', () => ({
  useFormFields: <T>(selector: (context: [typeof form.fields, () => void]) => T) =>
    selector([form.fields, () => undefined]),
  useConfig: () => ({
    config: { routes: { admin: '/admin', api: '/api' }, serverURL: 'https://example.test' },
  }),
}))

const PORTRAIT =
  'This photo is taller than it is wide, so the wide band at the top shows only a slice of it. ' +
  'Choose a landscape photo at least 1600 pixels across.'

afterEach(() => {
  cleanup()
  form.fields = {}
})

describe('the note under a field', () => {
  it('is a polite live region, always there, so a warning is announced as it appears', () => {
    const { container, rerender } = render(createElement(FieldWarning, {}))
    const region = screen.getByRole('status')
    expect(region.textContent).toBe('')
    // Nothing shows: the region has no box of its own
    expect(region.childElementCount).toBe(0)

    rerender(createElement(FieldWarning, { message: 'Check this.' }))
    expect(screen.getByRole('status')).toBe(region)
    expect(region.textContent).toBe('Check this.')
    // In the help's type, marked as a warning, with its triangle hidden from screen readers
    const note = region.firstElementChild!
    expect(note.className).toBe('field-description field-warning__note')
    expect(container.querySelector('svg')?.getAttribute('aria-hidden')).toBe('true')
  })
})

describe('a date after today', () => {
  const today = localDate(new Date())
  // As the day-only date picker sends a day: noon UTC
  const picked = (day: string) => `${day}T12:00:00.000Z`
  const shown = (value: unknown) => {
    form.fields = { date: { value } }
    render(createElement(FutureDateWarning, { path: 'date', message: FUTURE_SERMON_WARNING }))
    const text = screen.getByRole('status').textContent
    cleanup()
    return text
  }

  it('is pointed out as soon as it’s picked', () => {
    expect(shown(picked(addDays(today, 1)))).toBe(FUTURE_SERMON_WARNING)
    expect(shown(picked(addDays(today, 400)))).toBe(FUTURE_SERMON_WARNING)
  })

  it('isn’t for today, a day before, or no date yet', () => {
    expect(shown(picked(today))).toBe('')
    expect(shown(picked(addDays(today, -7)))).toBe('')
    expect(shown(null)).toBe('')
    expect(shown(undefined)).toBe('')
  })
})

describe('a hero photo', () => {
  const lookups = vi.fn<(url: string, init: RequestInit) => Promise<Partial<Response>>>()
  const sizes: Record<string, { width: number; height: number }> = {
    '11': { width: 1707, height: 2560 },
    '12': { width: 2560, height: 1440 },
    '13': { width: 1200, height: 800 },
    '21': { width: 2000, height: 2000 },
    '22': { width: 1600, height: 1067 },
  }

  beforeEach(() => {
    lookups.mockImplementation(async (url) => {
      const id = new URL(url).pathname.split('/').pop()!
      return { ok: true, json: async () => sizes[id] }
    })
    vi.stubGlobal('fetch', lookups)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    lookups.mockReset()
  })

  const choose = async (value: unknown) => {
    form.fields = { 'hero.photo': { value } }
    const view = render(createElement(WidePhotoWarning, { path: 'hero.photo' }))
    // The lookup's answer
    await act(async () => {})
    return view
  }

  it('looks up the photo chosen, and warns when it’s taller than it is wide', async () => {
    await choose(11)
    expect(lookups).toHaveBeenCalledOnce()
    const [url, init] = lookups.mock.calls[0]
    expect(url).toBe(
      'https://example.test/api/media/11?depth=0&select[width]=true&select[height]=true',
    )
    expect(init).toMatchObject({ credentials: 'include' })
    expect(screen.getByRole('status').textContent).toBe(PORTRAIT)
  })

  it('warns about a narrow one, and says nothing of one that suits the band', async () => {
    await choose(13)
    expect(screen.getByRole('status').textContent).toBe(
      'This photo is only 1200 pixels across, so it looks blurry stretched across a computer ' +
        'screen. Choose a landscape photo at least 1600 pixels across.',
    )
    cleanup()
    await choose(12)
    expect(screen.getByRole('status').textContent).toBe('')
  })

  it('follows the photo as another is chosen or it’s removed, looking each up once', async () => {
    const SQUARE =
      'This photo is square, so the wide band at the top shows only a slice of it. Choose a ' +
      'landscape photo at least 1600 pixels across.'
    const { rerender } = await choose(22)
    expect(screen.getByRole('status').textContent).toBe('')
    const chosen = async (value: unknown) => {
      form.fields = { 'hero.photo': { value } }
      rerender(createElement(WidePhotoWarning, { path: 'hero.photo' }))
      await act(async () => {})
      return screen.getByRole('status').textContent
    }

    expect(await chosen(21)).toBe(SQUARE)
    expect(await chosen(null)).toBe('')
    // As a populated document, as a drawer may give it
    expect(await chosen({ id: 22, width: 1600 })).toBe('')
    expect(await chosen(21)).toBe(SQUARE)
    expect(lookups.mock.calls.map(([url]) => new URL(url).pathname)).toEqual([
      '/api/media/22',
      '/api/media/21',
    ])
  })

  it('says nothing when the lookup fails', async () => {
    lookups.mockImplementation(async () => ({ ok: false }))
    await choose(14)
    expect(screen.getByRole('status').textContent).toBe('')
    lookups.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    cleanup()
    await choose(15)
    expect(screen.getByRole('status').textContent).toBe('')
  })
})
