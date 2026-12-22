// The warning under a field in the admin (src/fields/FieldWarning.tsx): a sermon's or hymn's date
// after today, and a hero photo that doesn't suit the wide band at the top of a page
import { act, cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  FieldWarning,
  FutureDateWarning,
  MissingPageWarning,
  WidePhotoWarning,
} from '@/fields/FieldWarning'
import { FUTURE_SERMON_WARNING } from '@/fields/warnings'
import { addDays, localDate } from '@/utilities/churchTime'

// The form around the field: its values as Payload's form keeps them
const form = vi.hoisted(() => ({ fields: {} as Record<string, { value: unknown }> }))
// The last save made in a drawer over the form
const saves = vi.hoisted(() => ({ mostRecentUpdate: null as object | null }))
vi.mock('@payloadcms/ui', () => ({
  useDocumentEvents: () => saves,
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
  saves.mostRecentUpdate = null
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
      'https://example.test/api/media/11?depth=0&select[width]=true&select[height]=true' +
        '&select[focalX]=true&select[focalY]=true&select[url]=true&select[updatedAt]=true' +
        '&select[sizes]=true',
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

  it('follows the photo as another is chosen or it’s removed, and each is looked up again', async () => {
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
      '/api/media/22',
      '/api/media/21',
    ])
  })

  it('shows what it knew of a photo at once, while it looks it up again', async () => {
    await choose(11)
    cleanup()
    lookups.mockImplementation(() => new Promise(() => {}))
    await choose(11)
    expect(screen.getByRole('status').textContent).toBe(PORTRAIT)
  })

  it('looks the photo up again after a save in its drawer, such as a new focal point', async () => {
    const { rerender } = await choose(12)
    const position = () => document.querySelector('img')?.style.objectPosition
    lookups.mockImplementation(async () => ({
      ok: true,
      json: async () => ({ ...sizes['13'], focalX: 10, focalY: 90, url: '/api/media/file/a.jpg' }),
    }))
    saves.mostRecentUpdate = { entitySlug: 'media', id: 12, operation: 'update' }
    rerender(createElement(WidePhotoWarning, { path: 'hero.photo' }))
    await act(async () => {})
    expect(position()).toBe('10% 90%')
    expect(screen.getByRole('status').textContent).toContain('only 1200 pixels across')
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

describe('the crop preview under a hero photo', () => {
  const FRAME_LABEL = 'Preview of how the top of the page crops this photo'
  const photos: Record<string, object> = {
    // Portrait, focal point toward the top left
    '31': {
      width: 1707,
      height: 2560,
      focalX: 20,
      focalY: 15,
      url: '/api/media/file/portrait.jpg',
      updatedAt: '2026-12-01T00:00:00.000Z',
      sizes: {
        small: { url: '/api/media/file/portrait-600x900.jpg', width: 600 },
        medium: { url: '/api/media/file/portrait-900x1350.jpg', width: 900 },
      },
    },
    // Landscape, focal point low and to the right, no smaller copies
    '32': {
      width: 2560,
      height: 1440,
      focalX: 80,
      focalY: 70,
      url: '/api/media/file/landscape.jpg',
      updatedAt: '2026-12-02T00:00:00.000Z',
      sizes: {},
    },
    // Landscape without a focal point
    '33': { width: 2560, height: 1440, url: '/api/media/file/plain.jpg', sizes: {} },
  }

  beforeEach(() => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url: string) => ({
        ok: true,
        json: async () => photos[new URL(url).pathname.split('/').pop()!],
      })),
    )
  })
  afterEach(() => vi.unstubAllGlobals())

  const show = async (id: number) => {
    form.fields = { 'hero.photo': { value: id } }
    render(createElement(WidePhotoWarning, { path: 'hero.photo' }))
    await act(async () => {})
    return screen.queryByRole('group', { name: FRAME_LABEL })
  }

  it('shows a portrait photo in a phone and a computer frame, at its focal point', async () => {
    const preview = (await show(31))!
    expect(preview).not.toBeNull()
    expect(preview.textContent).toBe('On a phoneOn a computer')
    const frames = [...preview.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(frames.map((frame) => frame.dataset.frame)).toEqual(['phone', 'computer'])
    expect(frames.map((frame) => frame.style.aspectRatio)).toEqual(['390 / 351', '1425 / 652'])
    for (const frame of frames) {
      const img = frame.querySelector('img')!
      // Decorative, the smaller copy (never the original), cropped to cover at the focal point
      expect(img.getAttribute('alt')).toBe('')
      expect(img.getAttribute('src')).toBe(
        '/api/media/file/portrait-600x900.jpg?2026-12-01T00%3A00%3A00.000Z',
      )
      expect(img.style.objectFit).toBe('cover')
      expect(img.style.objectPosition).toBe('20% 15%')
    }
  })

  it('shows a landscape photo the same way, from the photo itself when it has no copies', async () => {
    const preview = (await show(32))!
    const imgs = [...preview.querySelectorAll('img')]
    expect(imgs).toHaveLength(2)
    for (const img of imgs) {
      expect(img.getAttribute('alt')).toBe('')
      expect(img.getAttribute('src')).toContain('/api/media/file/landscape.jpg')
      expect(img.style.objectPosition).toBe('80% 70%')
    }
  })

  it('is 280 tall on a phone for the Sermons, Resources and Contact pages’ short band', async () => {
    form.fields = { 'hero.photo': { value: 32 } }
    render(createElement(WidePhotoWarning, { path: 'hero.photo', band: 'short' }))
    await act(async () => {})
    const frames = [...document.querySelectorAll<HTMLElement>('[data-frame]')]
    expect(frames.map((frame) => frame.style.aspectRatio)).toEqual(['390 / 280', '1425 / 652'])
    expect(document.body.textContent).not.toContain('only as tall as its words')
  })

  it('follows the Height beside a page heading’s photo: full when Tall, a typical one otherwise', async () => {
    const heading = async (size: unknown) => {
      cleanup()
      form.fields = { 'layout.0.photo': { value: 32 }, 'layout.0.size': { value: size } }
      render(createElement(WidePhotoWarning, { path: 'layout.0.photo', band: 'heading' }))
      await act(async () => {})
      return [...document.querySelectorAll<HTMLElement>('[data-frame]')].map(
        (frame) => frame.style.aspectRatio,
      )
    }
    expect(await heading('tall')).toEqual(['390 / 351', '1425 / 652'])
    expect(document.body.textContent).not.toContain('only as tall as its words')
    expect(await heading('short')).toEqual(['390 / 220', '1425 / 300'])
    expect(document.body.textContent).toContain('only as tall as its words')
  })

  it('leaves the position to the browser’s center when no focal point is set', async () => {
    const preview = (await show(33))!
    expect(preview.querySelector('img')!.style.objectPosition).toBe('')
  })

  it('isn’t shown with no photo chosen, and isn’t a live region of its own', async () => {
    form.fields = { 'hero.photo': { value: null } }
    render(createElement(WidePhotoWarning, { path: 'hero.photo' }))
    await act(async () => {})
    expect(screen.queryByRole('group', { name: FRAME_LABEL })).toBeNull()
    expect(screen.getAllByRole('status')).toHaveLength(1)
  })
})

describe('where a link goes', () => {
  const MISSING =
    'There’s no published page at /missions, so this link would show “Page not found”. Publish ' +
    'the page first, or check the address.'
  const published = new Set(['giving'])
  const lookups = vi.fn<(url: string, init: RequestInit) => Promise<Partial<Response>>>()

  beforeEach(() => {
    vi.useFakeTimers()
    lookups.mockImplementation(async (url) => {
      const slug = new URL(url).searchParams.get('where[slug][equals]')!
      return { ok: true, json: async () => ({ docs: published.has(slug) ? [{ id: 1 }] : [] }) }
    })
    vi.stubGlobal('fetch', lookups)
  })

  afterEach(() => {
    vi.useRealTimers()
    vi.unstubAllGlobals()
    lookups.mockReset()
  })

  const wait = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms))
  const open = () => {
    const field = () => createElement(MissingPageWarning, { path: 'url' })
    form.fields = { url: { value: '' } }
    const { rerender } = render(field())
    return (value: string) => {
      form.fields = { url: { value } }
      rerender(field())
    }
  }
  const warning = () => screen.getByRole('status').textContent

  it('is looked up once typing stops, and warns when no published page is there', async () => {
    const type = open()
    type('/mis')
    await wait(200)
    type('/missions#trips')
    await wait(399)
    expect(lookups).not.toHaveBeenCalled()
    expect(warning()).toBe('')
    await wait(1)
    expect(lookups).toHaveBeenCalledOnce()
    const [url, init] = lookups.mock.calls[0]
    expect(url).toBe(
      'https://example.test/api/pages?where[slug][equals]=missions' +
        '&where[_status][equals]=published&limit=1&depth=0&select[slug]=true',
    )
    expect(init).toMatchObject({ credentials: 'include' })
    expect(warning()).toBe(MISSING)

    // Nothing while another address is looked up, nor for a page that's published
    type('/giving')
    expect(warning()).toBe('')
    await wait(400)
    expect(warning()).toBe('')
  })

  it('isn’t looked up unless it names a page in Pages', async () => {
    const type = open()
    for (const value of ['/', '/about', '/podcast.xml', 'https://example.org/missions']) {
      type(value)
      await wait(400)
    }
    expect(lookups).not.toHaveBeenCalled()
    expect(warning()).toBe('')
  })

  it('gives up on an address that’s changed, and says nothing when the lookup fails', async () => {
    const type = open()
    lookups.mockImplementation(() => new Promise(() => {}))
    type('/missions')
    await wait(400)
    type('/missing')
    expect(lookups.mock.calls[0][1].signal?.aborted).toBe(true)

    lookups.mockImplementation(async () => ({ ok: false }))
    await wait(400)
    expect(warning()).toBe('')
    lookups.mockImplementation(async () => {
      throw new TypeError('Failed to fetch')
    })
    type('/missions')
    await wait(400)
    expect(warning()).toBe('')
  })
})
