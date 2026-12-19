import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement, type ReactElement } from 'react'
import { hydrateRoot, type Root } from 'react-dom/client'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SermonListItem } from '@/sermons/queries'
import { FakeAudio } from '../helpers/fakeAudio'

const ID = '4f1c2b3a-1111-4222-8333-944455556666'
const SRC = `/sermons/audio/${ID}.mp3`
const TITLE = 'Babylon and the People of God'
const STORAGE_KEY = 'cbc-sermon-progress'

// Each test starts with a fresh player, as a new visit would
const load = async () => {
  const [{ SermonPlayButton }, { SermonTimeLeft }, { SermonCard }, { SermonPanel }] =
    await Promise.all([
      import('@/components/Sermons/SermonPlayButton'),
      import('@/components/Sermons/SermonTimeLeft'),
      import('@/components/Sermons/SermonCard'),
      import('@/HomePage/components/SermonPanel'),
    ])
  return { SermonPlayButton, SermonTimeLeft, SermonCard, SermonPanel }
}
let ui: Awaited<ReturnType<typeof load>>

const sermon = (src = SRC, title = TITLE) =>
  createElement(
    'div',
    { 'data-sermon-card': '', 'data-testid': title },
    createElement(ui.SermonPlayButton, { duration: 1500, href: '/sermons/babylon', src, title }),
    createElement('p', null, createElement(ui.SermonTimeLeft, { fallback: '25 min', src, title })),
  )

/** A sermon card as the lists show it, with this recording */
const listed = (audio: object) =>
  createElement(ui.SermonCard, {
    sermon: {
      id: 1,
      title: TITLE,
      slug: 'babylon',
      date: '2026-12-06T16:00:00.000Z',
      audio,
    } as SermonListItem,
  })

/** The words on the screen, without what only screen readers hear */
const visible = (element: Element | null | undefined) => {
  const copy = element?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
  return copy?.textContent?.replace(/\u00a0/g, ' ')
}
/** What a screen reader reads out, without what it skips */
const heard = (element: Element | null | undefined) => {
  const copy = element?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('[aria-hidden="true"]').forEach((hidden) => hidden.remove())
  return copy?.textContent?.replace(/\u00a0/g, ' ')
}
const card = (title = TITLE) => within(screen.getByTestId(title))
/** The round play button (the only one on the page, or the one in the card) */
const playButton = (title = TITLE) =>
  (screen.queryByTestId(title) ?? document.body).querySelector<HTMLElement>('[data-play-button]')!
/** Resume, among the details */
const resume = () => screen.getByText('Resume', { selector: 'button' })
const details = (title = TITLE) => visible(screen.getByTestId(title).querySelector('p'))
const ring = () => document.querySelector('[data-ring]')?.getAttribute('stroke-dashoffset')
const describedBy = (element: HTMLElement) =>
  document.getElementById(element.getAttribute('aria-describedby') ?? '')?.textContent

const remember = (value: unknown) =>
  localStorage.setItem(STORAGE_KEY, typeof value === 'string' ? value : JSON.stringify(value))
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')

describe('a sermon’s play button', () => {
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
    vi.useRealTimers()
  })

  it('plays the sermon, named for it, and says Pause once it does', () => {
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    expect(screen.getByRole('button', { name: `Pause ${TITLE}` })).toBeTruthy()
    expect(FakeAudio.last.played).toEqual([SRC])
  })

  it('shows nothing that looks playable without a recording', () => {
    const { container } = render(
      createElement(ui.SermonPlayButton, { href: '/sermons/grace', title: 'Grace' }),
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })

  it('plays one sermon at a time, and goes back to Play when it ends', () => {
    render(createElement('div', null, sermon('/a.mp3', 'A'), sermon('/b.mp3', 'B')))
    fireEvent.click(screen.getByRole('button', { name: 'Play A' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play B' }))
    expect(screen.getByRole('button', { name: 'Pause B' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play A' })).toBeTruthy()
    FakeAudio.last.playTo(60)
    FakeAudio.last.finish()
    expect(screen.getByRole('button', { name: 'Play A' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play B' })).toBeTruthy()
    expect(details('B')).toBe('Played')
  })

  it('is a link to the sermon’s player until the page is interactive', () => {
    const html = renderToString(
      createElement(ui.SermonPlayButton, { href: '/sermons/grace', src: '/a.mp3', title: 'Grace' }),
    )
    expect(html).toContain('href="/sermons/grace#listen"')
    expect(html).toContain('Listen to Grace')
  })

  it('says the time left in each state', () => {
    render(createElement('div', null, sermon(), sermon('/b.mp3', 'B')))
    // Not started: its length
    expect(details()).toBe('25 min')

    // Playing: to the second
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    expect(details()).toBe('25:00 left')
    FakeAudio.last.playTo(378)
    expect(details()).toBe('18:42 left')

    // Paused partway
    fireEvent.click(screen.getByRole('button', { name: `Pause ${TITLE}` }))
    expect(details()).toBe('18:42 left')
    expect(screen.getByRole('button', { name: `Resume ${TITLE} at 6:18` })).toBeTruthy()

    // Another sermon started: this one was started before, and can be resumed
    fireEvent.click(screen.getByRole('button', { name: 'Play B' }))
    expect(details()).toBe('18 min left · Resume')

    // Finished
    fireEvent.click(resume())
    FakeAudio.last.playTo(1400)
    FakeAudio.last.finish()
    expect(details()).toBe('Played')
  })

  it('draws the ring only when it has grown about half a pixel, not every second', () => {
    render(sermon())
    // Nothing until it's started
    expect(ring()).toBeUndefined()
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    FakeAudio.last.playTo(0, 20 * 60)
    const start = ring()
    expect(start).toBeTruthy()

    // A 20-minute sermon: the time left changes each second, the ring every 3.6 seconds or so
    const drawn = new Set([start])
    for (let time = 0.25; time <= 3.5; time += 0.25) {
      FakeAudio.last.playTo(time)
      drawn.add(ring())
    }
    expect(details()).toBe('19:57 left')
    expect(drawn.size).toBe(1)
    FakeAudio.last.playTo(3.75)
    expect(ring()).not.toBe(start)

    // Pausing draws it at once, where it stopped
    FakeAudio.last.playTo(5)
    const before = ring()
    fireEvent.click(screen.getByRole('button', { name: `Pause ${TITLE}` }))
    expect(ring()).not.toBe(before)
  })

  it('remembers where it was left, and resumes there on the next visit', async () => {
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    FakeAudio.last.playTo(432.4)
    fireEvent.click(screen.getByRole('button', { name: `Pause ${TITLE}` }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 432, 1500]] })

    // The next visit
    cleanup()
    vi.resetModules()
    ui = await load()
    render(sermon())
    // The play button and Resume say the same, as they do the same
    const [button, link] = card().getAllByRole('button', { name: `Resume ${TITLE} at 7:12` })
    expect(button).toBe(playButton())
    expect(link).toBe(resume())
    expect(describedBy(button)).toBe('7 of 25 minutes played')
    expect(details()).toBe('17 min left · Resume')

    // Resume, in the details, plays from there and puts the keyboard on the play button
    fireEvent.click(link)
    const audio = FakeAudio.last
    expect(audio.src).toBe(SRC)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: `Pause ${TITLE}` }))
    audio.duration = 1500
    audio.fire('loadedmetadata')
    expect(audio.currentTime).toBe(432)
    expect(details()).toBe('17:48 left')
  })

  it('marks it played in its last half minute, and starts it again from the top', async () => {
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    FakeAudio.last.playTo(1475)
    // Saved as it got there, in case the page is closed now
    expect(stored()).toEqual({ v: 1, s: [[ID, 1475, 1500]] })

    cleanup()
    vi.resetModules()
    ui = await load()
    render(sermon())
    const button = screen.getByRole('button', { name: `Play ${TITLE}` })
    expect(describedBy(button)).toBe('Played')
    expect(details()).toBe('Played')
    // The whole ring
    expect(ring()).toBe('0')
    fireEvent.click(button)
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(0)
  })

  it('ignores a remembered place it can’t trust', async () => {
    for (const value of [
      { v: 1, s: [[ID, -5, 1500]] },
      { v: 1, s: [[ID, 1600, 1500]] },
      'not json',
      { v: 9, s: [[ID, 432, 1500]] },
      { v: 1, s: 'x' },
    ]) {
      remember(value)
      vi.resetModules()
      ui = await load()
      render(sermon())
      expect(screen.getByRole('button', { name: `Play ${TITLE}` })).toBeTruthy()
      expect(details()).toBe('25 min')
      cleanup()
    }
  })

  it('keeps going when the browser won’t store anything', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('SecurityError')
    })
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('QuotaExceededError')
    })
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    FakeAudio.last.playTo(432)
    fireEvent.click(screen.getByRole('button', { name: `Pause ${TITLE}` }))
    expect(screen.getByRole('button', { name: `Resume ${TITLE} at 7:12` })).toBeTruthy()
  })

  it('saves its place as the page is hidden or closed, between the saves while playing', () => {
    // The handlers this player adds, called directly: earlier tests' players are listening too
    const onWindow = vi.spyOn(window, 'addEventListener')
    const onDocument = vi.spyOn(document, 'addEventListener')
    const handler = (calls: unknown[][], type: string) =>
      calls.find(([name]) => name === type)?.[1] as () => void
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    FakeAudio.last.playTo(100)
    expect(stored()).toEqual({ v: 1, s: [[ID, 100, 1500]] })
    // Not saved again until 15 seconds later
    FakeAudio.last.playTo(110)
    expect(stored()).toEqual({ v: 1, s: [[ID, 100, 1500]] })

    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
    try {
      handler(onDocument.mock.calls, 'visibilitychange')()
    } finally {
      Reflect.deleteProperty(document, 'visibilityState')
    }
    expect(stored()).toEqual({ v: 1, s: [[ID, 110, 1500]] })

    FakeAudio.last.playTo(120)
    handler(onWindow.mock.calls, 'pagehide')()
    expect(stored()).toEqual({ v: 1, s: [[ID, 120, 1500]] })
  })

  it('picks up a place saved in another tab', () => {
    render(sermon())
    expect(details()).toBe('25 min')
    remember({ v: 1, s: [[ID, 432, 1500]] })
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    })
    expect(details()).toBe('17 min left · Resume')
    expect(playButton().getAttribute('aria-label')).toBe(`Resume ${TITLE} at 7:12`)
  })

  it('says when a sermon can’t be played, and tries again when it’s pressed again', () => {
    vi.useFakeTimers()
    remember({ v: 1, s: [[ID, 432, 1500]] })
    render(sermon())
    fireEvent.click(playButton())
    FakeAudio.last.error = { code: 4 }
    FakeAudio.last.fire('error')
    act(() => vi.advanceTimersByTime(1000))
    expect(document.querySelector('[role="status"]')?.textContent).toBe(
      `${TITLE} couldn’t be played.`,
    )
    // Back as it was, its place kept
    expect(details()).toBe('17 min left · Resume')
    expect(stored()).toEqual({ v: 1, s: [[ID, 432, 1500]] })

    expect(playButton().getAttribute('aria-label')).toBe(`Resume ${TITLE} at 7:12`)
    fireEvent.click(playButton())
    expect(FakeAudio.last.played).toEqual([SRC, SRC])
    FakeAudio.last.duration = 1500
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(432)
  })

  it('shows the time left once started when the site doesn’t know the length', async () => {
    const element = listed({ id: 1, publicId: ID, filename: 'babylon.mp3' })
    const line = () => visible(document.querySelector('time')?.parentElement)

    // Just the date until it's started, with no dot left dangling
    const html = renderToString(element)
    expect(html).not.toMatch(/·|min left|Resume|Played/)

    remember({ v: 1, s: [[ID, 432, 1500]] })
    expect(await hydrate(element, html)).toEqual([])
    expect(line()).toMatch(/^\w+, December 6, 2026 · 17 min left · Resume$/)
    // Screen readers hear a comma for each dot, so the parts don't run together
    expect(heard(document.querySelector('time')?.parentElement)).toMatch(
      /^\w+, December 6, 2026, 17 min left, Resume$/,
    )
  })

  it('describes the progress, and tells screen readers only when something changes', () => {
    vi.useFakeTimers()
    render(sermon())
    fireEvent.click(screen.getByRole('button', { name: `Play ${TITLE}` }))
    const status = () => document.querySelector('[role="status"]')?.textContent
    FakeAudio.last.playTo(420)
    expect(describedBy(screen.getByRole('button', { name: `Pause ${TITLE}` }))).toBe(
      '7 of 25 minutes played',
    )
    // Playing on says nothing
    for (let time = 421; time < 480; time++) FakeAudio.last.playTo(time)
    act(() => vi.advanceTimersByTime(1000))
    expect(status()).toBe('')
    FakeAudio.last.finish()
    act(() => vi.advanceTimersByTime(1000))
    expect(status()).toBe(`${TITLE} has finished.`)
  })

  // The Sermons page's Latest Sermon is the same card, in its featured look
  it('says the same on the Sermons page', async () => {
    remember({ v: 1, s: [[ID, 432, 1500]] })
    const element = createElement(ui.SermonCard, {
      look: 'featured',
      sermon: {
        id: 1,
        title: TITLE,
        slug: 'babylon',
        date: '2026-12-06T16:00:00.000Z',
        service: 'morning',
        audio: { id: 1, publicId: ID, filename: 'babylon.mp3', duration: 1500 },
      } as SermonListItem,
    })
    const html = renderToString(element)
    // Was: its service and length too, as in the lists
    expect(html).not.toMatch(/min left|Resume|Played|25 min|Morning/)
    expect(await hydrate(element, html)).toEqual([])
    expect(visible(document.body)).toContain('Sunday, December 6, 2026 · 17 min left · Resume')
    expect(playButton().getAttribute('aria-label')).toBe(`Resume ${TITLE} at 7:12`)
  })

  it('sends every visitor the same HTML, and shows what’s remembered once interactive', async () => {
    const element = listed({ id: 1, publicId: ID, filename: 'babylon.mp3', duration: 1500 })
    const fresh = renderToString(element)
    remember({ v: 1, s: [[ID, 432, 1500]] })
    expect(renderToString(element)).toBe(fresh)
    expect(fresh).toContain('25 min')

    const errors = await hydrate(element, fresh)
    expect(errors).toEqual([])
    expect(playButton().getAttribute('aria-label')).toBe(`Resume ${TITLE} at 7:12`)
    expect(visible(document.body)).toContain('17 min left · Resume')
  })

  it('says the same on the home page', async () => {
    remember({ v: 1, s: [[ID, 432, 1500]] })
    const element = createElement(ui.SermonPanel, {
      content: {
        heading: 'Most Recent Sermon',
        sermon: {
          id: 1,
          title: TITLE,
          slug: 'babylon',
          date: '2026-12-06T16:00:00.000Z',
          service: 'morning',
          audio: { id: 1, publicId: ID, filename: 'babylon.mp3', duration: 1500 },
        } as SermonListItem,
      },
    })
    const html = renderToString(element)
    // Nothing about the time left in the HTML: the design shows no length, nor the service
    expect(html).not.toMatch(/min left|Resume|Played|25 min|Morning/)
    expect(await hydrate(element, html)).toEqual([])
    expect(visible(document.body)).toContain('Sunday, December 6, 2026 · 17 min left · Resume')
    expect(playButton().getAttribute('aria-label')).toBe(`Resume ${TITLE} at 7:12`)
    fireEvent.click(resume())
    expect(document.activeElement).toBe(screen.getByRole('button', { name: `Pause ${TITLE}` }))
  })
})

const hydrated: Root[] = []

/** Hydrates the server's HTML as the browser would, and returns any mismatch React reports */
async function hydrate(element: ReactElement, html: string) {
  const container = document.createElement('div')
  container.innerHTML = html
  document.body.append(container)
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
