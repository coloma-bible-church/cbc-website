import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SermonAudio } from '@/payload-types'
import type { SermonListItem } from '@/sermons/queries'
import { FakeAudio } from '../helpers/fakeAudio'

const ID = '0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e'
const SRC = `/sermons/audio/${ID}.mp3`
const STORED = 'https://staudabc123.blob.core.windows.net/sermons/Sermon%203.mp3'
const STORAGE_KEY = 'cbc-sermon-progress'

const recording: SermonAudio = {
  id: 7,
  publicId: ID,
  filename: 'Sermon 3.mp3',
  mimeType: 'audio/mpeg',
  filesize: 40_000_000,
  duration: 2700,
  url: 'https://staudabc123.blob.core.windows.net/sermons/Sermon 3.mp3',
  updatedAt: '2024-03-10T16:00:00.000Z',
  createdAt: '2024-03-10T16:00:00.000Z',
}

// Each test starts with a fresh player, as a new visit would
const load = async () => {
  const [{ SermonPlayer }, { SermonPlayButton }, { NowPlaying }, { SermonCard }] =
    await Promise.all([
      import('@/components/Sermons/SermonPlayer'),
      import('@/components/Sermons/SermonPlayButton'),
      import('@/components/Sermons/NowPlaying'),
      import('@/components/Sermons/SermonCard'),
    ])
  return { SermonPlayer, SermonPlayButton, NowPlaying, SermonCard }
}
let ui: Awaited<ReturnType<typeof load>>

const page = (audio: SermonAudio = recording) =>
  createElement(ui.SermonPlayer, {
    audio,
    href: '/sermons/grace',
    speaker: 'Dan Smith',
    title: 'Grace',
  })
const player = (audio: SermonAudio = recording) => render(page(audio)).container
/** The sermon's page: its player, in its own group */
const onPage = () => within(screen.getByRole('group', { name: 'Recording of Grace' }))
const slider = () => onPage().getByRole('slider', { name: 'Position in Grace' })

const remember = (value: unknown) => localStorage.setItem(STORAGE_KEY, JSON.stringify(value))
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
/** The words on the screen, without what only screen readers hear */
const visible = (element: Element | null | undefined) => {
  const copy = element?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
  return copy?.textContent
}

describe('the sermon player', () => {
  beforeEach(async () => {
    vi.resetModules()
    localStorage.clear()
    vi.stubGlobal('Audio', FakeAudio)
    ui = await load()
  })
  afterEach(() => {
    cleanup()
    hydrated.splice(0).forEach((root) => act(() => root.unmount()))
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  // Was: the page's player was always the browser's own, of the stored file. It now is only until
  // the page is interactive (and without JavaScript); then it's the site's, on the shared audio.
  it('sends the browser’s own player of the stored file, for before the page is interactive', () => {
    const html = document.createElement('div')
    html.innerHTML = renderToString(page())
    expect(html.querySelector('audio')?.getAttribute('src')).toBe(STORED)
    expect(html.querySelector('audio')?.getAttribute('preload')).toBe('none')
    // Made from the recording's public id, never its id
    const download = `${SRC}?download`
    expect([...html.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      download,
      download,
    ])
  })

  it('downloads through the site’s own address', () => {
    player()
    expect(screen.getByRole('link', { name: 'Download Audio: Grace' }).getAttribute('href')).toBe(
      `${SRC}?download`,
    )
  })

  it('says “Download Audio”, as the sermon lists do, then what the file is', () => {
    expect(visible(player(recording).querySelector('p'))).toBe(
      'Download Audio (MP3, 45 min, 40 MB)',
    )
    // The format is all there is to say of a file without its length or size
    const m4a = { ...recording, filename: 'Sermon 3.m4a', duration: null, filesize: null }
    expect(visible(player(m4a).querySelector('p'))).toBe('Download Audio (M4A)')
  })

  it('plays and describes the cleaned-up copy, and the original when that’s chosen', () => {
    const copy = 'https://staudabc123.blob.core.windows.net/sermons/cleaned/x.mp3'
    const cleaned: SermonAudio = {
      ...recording,
      filename: 'Sermon 3.m4a',
      mimeType: 'audio/mp4',
      cleaned: { file: 'cleaned/x.mp3', url: copy, filesize: 30_000_000, duration: 2400 },
    }
    const details = (audio: SermonAudio) => {
      const html = document.createElement('div')
      html.innerHTML = renderToString(page(audio))
      return [html.querySelector('audio')?.getAttribute('src'), visible(html.querySelector('p'))]
    }
    expect(details(cleaned)).toEqual([copy, 'Download Audio (MP3, 40 min, 30 MB)'])
    expect(details({ ...cleaned, sound: { useOriginal: true } })).toEqual([
      STORED,
      'Download Audio (M4A, 45 min, 40 MB)',
    ])

    // The card's length and address are the copy's too
    const sermon = { id: 1, title: 'Grace', slug: 'grace', date: '2024-03-10T16:00:00.000Z' }
    const { container } = render(
      createElement(ui.SermonCard, { sermon: { ...sermon, audio: cleaned } as SermonListItem }),
    )
    expect(container.textContent).toContain('40 min')
    expect(container.querySelector('a[download]')?.getAttribute('href')).toBe(`${SRC}?download`)
  })

  // Was: an underlined link in the body's font, unlike the lists' and without the sermon's title
  it('is the sermon lists’ Download Audio link, from the same component', () => {
    const card = render(
      createElement(ui.SermonCard, {
        sermon: {
          id: 1,
          title: 'Grace',
          slug: 'grace',
          date: '2024-03-10T16:00:00.000Z',
          audio: recording,
        } as SermonListItem,
      }),
    ).container.querySelector<HTMLAnchorElement>('a[download]')!
    const onPlayer = player().querySelector<HTMLAnchorElement>('a[download]')!
    for (const link of [card, onPlayer]) {
      expect(link.getAttribute('href')).toBe(`${SRC}?download`)
      expect(visible(link)).toBe('Download Audio')
      // Names the sermon for screen readers, which may come to it from a list of links
      expect(link.querySelector('.sr-only')?.textContent).toBe(': Grace')
      expect(link.querySelector('svg')).toBeTruthy()
    }
    // The same look, each placed by its own margins
    const look = (link: Element) =>
      link.className.split(' ').filter((name) => !/(^|:)-?m[tby]?-/.test(name))
    expect(look(onPlayer)).toEqual(look(card))
    expect(look(card)).toEqual(
      expect.arrayContaining(['font-heading', 'font-semibold', 'hover:underline', 'min-h-11']),
    )
    // Only the player says what the file is
    expect(card.parentElement?.textContent).not.toContain('MP3')
  })

  // Was: the browser's own player (54px) gave way to the site's (84px on a phone), so everything
  // under it moved down as the page became interactive
  it('is as tall before the page is interactive as after', async () => {
    const minHeights = (element: Element | null | undefined) =>
      (element?.className.split(' ') ?? []).filter((name) => name.includes('min-h-'))
    const element = page()
    const html = renderToString(element)
    const before = document.createElement('div')
    before.innerHTML = html
    const row = before.querySelector('audio')?.parentElement
    // 84px where the controls wrap, 54px where they don't (the browser's player), 60px from md up
    expect(minHeights(row)).toEqual([
      'min-h-[84px]',
      '@min-[22rem]/listen:max-md:min-h-[54px]',
      'md:min-h-[60px]',
    ])
    // Its width, which the controls wrap by, is the row's own
    expect(row?.parentElement?.className).toBe('@container/listen')

    expect(await hydrate(element, html)).toEqual([])
    const group = screen.getByRole('group', { name: 'Recording of Grace' })
    expect(minHeights(group)).toEqual(minHeights(row))
    expect(group.parentElement?.className).toBe('@container/listen')
  })

  // Was: checked the browser's own player's src. The site's player plays the stored file now.
  it('only plays a recording that has no public id yet, which has no address', () => {
    const container = player({ ...recording, publicId: null })
    expect(container.querySelectorAll('a')).toHaveLength(0)
    expect(container.textContent).not.toContain('Download')
    fireEvent.click(onPage().getByRole('button', { name: 'Play Grace' }))
    expect(FakeAudio.last.played).toEqual([STORED])

    const html = renderToString(page({ ...recording, publicId: null }))
    expect(html).toContain(`src="${STORED}"`)
    expect(html).not.toContain('href')
  })

  it('becomes the site’s player once interactive, with no audio element of its own', async () => {
    const element = page()
    const html = renderToString(element)
    expect(await hydrate(element, html)).toEqual([])
    expect(document.querySelector('audio')).toBeNull()
    expect(onPage().getByRole('button', { name: 'Play Grace' })).toBeTruthy()
    for (const name of [
      'Back 15 seconds',
      'Forward 30 seconds',
      'Start over',
      'Playback speed, 1×',
    ]) {
      expect(onPage().getByRole('button', { name })).toBeTruthy()
    }
    expect(slider().getAttribute('aria-valuetext')).toBe('0:00 of 45:00')
    // The download link and what the file is stay as they were
    expect(screen.getByRole('link', { name: 'Download Audio: Grace' }).getAttribute('href')).toBe(
      `${SRC}?download`,
    )
  })

  it('plays the recording the cards play, at the site’s own address', () => {
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Play Grace' }))
    expect(FakeAudio.last.played).toEqual([SRC])
  })

  it('is the same sermon as its card: playing at its place, one audio element, one at a time', () => {
    const constructed = vi.fn()
    class CountedAudio extends FakeAudio {
      constructor() {
        super()
        constructed()
      }
    }
    vi.stubGlobal('Audio', CountedAudio)
    render(
      createElement(
        'div',
        null,
        createElement(
          'div',
          { 'data-testid': 'card' },
          createElement(ui.SermonPlayButton, {
            duration: 2700,
            href: '/sermons/grace',
            src: SRC,
            title: 'Grace',
          }),
        ),
        page(),
      ),
    )
    const card = within(screen.getByTestId('card'))
    fireEvent.click(card.getByRole('button', { name: 'Play Grace' }))
    FakeAudio.last.playTo(378, 2700)

    // The page shows it playing, where it's up to
    expect(onPage().getByRole('button', { name: 'Pause Grace' })).toBeTruthy()
    expect(slider().getAttribute('aria-valuetext')).toBe('6:18 of 45:00')

    // Pausing it on the page pauses the card's: they're the same
    fireEvent.click(onPage().getByRole('button', { name: 'Pause Grace' }))
    expect(FakeAudio.last.paused).toBe(true)
    expect(card.getByRole('button', { name: 'Resume Grace at 6:18' })).toBeTruthy()
    fireEvent.click(onPage().getByRole('button', { name: 'Resume Grace at 6:18' }))
    expect(FakeAudio.last.paused).toBe(false)
    expect(FakeAudio.last.played).toEqual([SRC, SRC])
    expect(FakeAudio.last.currentTime).toBe(378)

    // One audio element for the whole site, never on the page itself
    expect(constructed).toHaveBeenCalledTimes(1)
    expect(document.querySelector('audio')).toBeNull()
  })

  it('stops whatever else was playing', () => {
    render(
      createElement(
        'div',
        null,
        createElement(ui.SermonPlayButton, {
          duration: 1500,
          href: '/sermons/babylon',
          src: '/sermons/audio/other.mp3',
          title: 'Babylon',
        }),
        page(),
      ),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Play Babylon' }))
    fireEvent.click(onPage().getByRole('button', { name: 'Play Grace' }))
    expect(FakeAudio.last.played).toEqual(['/sermons/audio/other.mp3', SRC])
    expect(FakeAudio.last.src).toBe(SRC)
    expect(screen.getByRole('button', { name: 'Play Babylon' })).toBeTruthy()
  })

  it('shows a remembered place, and resumes it', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    const button = onPage().getByRole('button', { name: 'Resume Grace at 7:12' })
    expect(slider().getAttribute('aria-valuetext')).toBe('7:12 of 45:00')
    expect(onPage().getByText('7:12')).toBeTruthy()
    fireEvent.click(button)
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(432)
  })

  it('starts a sermon that isn’t playing from where its skip buttons go', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    // Forward from the remembered place
    fireEvent.click(onPage().getByRole('button', { name: 'Forward 30 seconds' }))
    expect(FakeAudio.last.paused).toBe(false)
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(462)
  })

  it('starts from a place chosen on the slider before it’s played', () => {
    player()
    fireEvent.change(slider(), { target: { value: '600' } })
    expect(FakeAudio.last.played).toEqual([SRC])
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(600)
    expect(slider().getAttribute('aria-valuetext')).toBe('10:00 of 45:00')
  })

  // The slider's end, before the recording says how long it is, is the site's length, which can
  // be a little more than the recording's: a place there was dropped, and it played from 0:00
  it('goes to the end when the slider is taken there before the recording’s length is known', () => {
    player()
    fireEvent.change(slider(), { target: { value: '2700' } })
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(2700)
  })

  it('goes no further than the recording’s end, when it’s shorter than the site says', () => {
    player()
    fireEvent.change(slider(), { target: { value: '2660' } })
    FakeAudio.last.duration = 2640
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(2640)
  })

  it('goes where the slider is taken while the recording is still loading', () => {
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Play Grace' }))
    fireEvent.change(slider(), { target: { value: '2700' } })
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(2700)
    expect(FakeAudio.last.paused).toBe(false)
  })

  it('forgets a remembered place past the end of a recording that has since been replaced', () => {
    remember({ v: 1, s: [[ID, 2000, 2700]] })
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Resume Grace at 33:20' }))
    FakeAudio.last.duration = 1500
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(0)
  })

  // It offered Resume at the place remembered before (8:20), and played from 0:00
  it('resumes from the start when it was taken back there, as its slider shows', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Resume Grace at 7:12' }))
    FakeAudio.last.playTo(500, 2700)
    fireEvent.click(onPage().getByRole('button', { name: 'Pause Grace' }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 500, 2700]] })

    fireEvent.change(slider(), { target: { value: '0' } })
    expect(slider().getAttribute('aria-valuetext')).toBe('0:00 of 45:00')
    fireEvent.click(onPage().getByRole('button', { name: 'Resume Grace at 0:00' }))
    expect(FakeAudio.last.paused).toBe(false)
    expect(FakeAudio.last.currentTime).toBe(0)
  })

  it('resumes from the start when it was skipped back there', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Start over' }))
    FakeAudio.last.playTo(12, 2700)
    fireEvent.click(onPage().getByRole('button', { name: 'Pause Grace' }))
    fireEvent.click(onPage().getByRole('button', { name: 'Back 15 seconds' }))
    expect(slider().getAttribute('aria-valuetext')).toBe('0:00 of 45:00')
    expect(onPage().getByRole('button', { name: 'Resume Grace at 0:00' })).toBeTruthy()
  })

  // Back 15 seconds started it from 0:00, though its slider showed it at the end
  it('skips from the end of a sermon it remembers finishing, where its slider shows it', () => {
    remember({ v: 1, s: [[ID, 2690, 2700]] })
    player()
    expect(slider().getAttribute('aria-valuetext')).toBe('45:00 of 45:00')
    fireEvent.click(onPage().getByRole('button', { name: 'Back 15 seconds' }))
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(2685)
    expect(FakeAudio.last.paused).toBe(false)
  })

  // The browser pauses a player taken off the page, as the browser's own is once the page is
  // interactive: what was playing stopped, and its place was lost
  it('carries on with what the browser’s own player was playing as the page becomes interactive', async () => {
    const element = page()
    let native: HTMLAudioElement | null = null
    const errors = await hydrate(element, renderToString(element), (container) => {
      native = container.querySelector('audio')
      // Playing, 42 seconds in (jsdom's audio element can't play)
      Object.defineProperties(native!, {
        paused: { configurable: true, value: false },
        currentTime: { configurable: true, value: 42 },
        pause: { configurable: true, value: vi.fn() },
      })
    })
    expect(errors).toEqual([])
    expect(document.querySelector('audio')).toBeNull()
    expect(native!.pause).toHaveBeenCalled()
    expect(onPage().getByRole('button', { name: 'Pause Grace' })).toBeTruthy()
    expect(FakeAudio.last.src).toBe(SRC)
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(42)
  })

  // Was: a Start over left a few seconds in kept the place before, so it offered Resume there
  it('starts over from 0:00, and from there next time when it’s left there', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Start over' }))
    FakeAudio.last.duration = 2700
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(0)
    expect(FakeAudio.last.paused).toBe(false)
    // Going back to the start is meant, so the place before is forgotten as it's left there
    FakeAudio.last.playTo(5, 2700)
    fireEvent.click(onPage().getByRole('button', { name: 'Pause Grace' }))
    expect(stored()).toEqual({ v: 1, s: [] })
    FakeAudio.last.play()
    FakeAudio.last.playTo(20, 2700)
    fireEvent.click(onPage().getByRole('button', { name: 'Pause Grace' }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 20, 2700]] })
  })

  it('keeps the place it had when a Start over can’t play', () => {
    remember({ v: 1, s: [[ID, 432, 2700]] })
    player()
    fireEvent.click(onPage().getByRole('button', { name: 'Start over' }))
    FakeAudio.last.error = { code: 2 }
    FakeAudio.last.fire('error')
    expect(stored()).toEqual({ v: 1, s: [[ID, 432, 2700]] })
    expect(onPage().getByRole('button', { name: 'Resume Grace at 7:12' })).toBeTruthy()
  })

  it('works by keyboard, its buttons named for what they do', () => {
    player()
    const names = [...onPage().getAllByRole('button')].map(
      (button) => button.getAttribute('aria-label') ?? button.textContent,
    )
    expect(names).toEqual([
      'Play Grace',
      'Back 15 seconds',
      'Forward 30 seconds',
      'Start over',
      'Playback speed, 1×',
    ])
    for (const control of [...onPage().getAllByRole('button'), slider()]) {
      expect(control.tagName).toMatch(/^(BUTTON|INPUT)$/)
      expect(control.getAttribute('tabindex')).toBeNull()
    }
  })
})

const hydrated: Root[] = []

/**
 * Hydrates the server's HTML as the browser would, and returns any mismatch React reports. `before`
 * gets the page as the browser shows it before then, as a visitor might use it.
 */
async function hydrate(
  element: ReactElement,
  html: string,
  before?: (container: HTMLElement) => void,
) {
  const container = document.createElement('div')
  container.innerHTML = html
  document.body.append(container)
  before?.(container)
  const errors: unknown[] = []
  const consoleError = vi.spyOn(console, 'error').mockImplementation((...args) => {
    errors.push(args)
  })
  await act(async () => {
    hydrated.push(
      hydrateRoot(container, element, { onRecoverableError: (error) => errors.push(error) }),
    )
  })
  consoleError.mockRestore()
  return errors
}
