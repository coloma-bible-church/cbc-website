import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { createElement, type ReactNode } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAudio } from '../helpers/fakeAudio'

const ID = '4f1c2b3a-1111-4222-8333-944455556666'
const SRC = `/sermons/audio/${ID}.mp3`
const TITLE = 'Babylon and the People of God'
const STORAGE_KEY = 'cbc-sermon-progress'

// Each test starts with a fresh player, as a new visit (a full page load) would
const load = async () => {
  const [{ SermonPlayButton }, { SermonTimeLeft }, { NowPlaying }] = await Promise.all([
    import('@/components/Sermons/SermonPlayButton'),
    import('@/components/Sermons/SermonTimeLeft'),
    import('@/components/Sermons/NowPlaying'),
  ])
  return { SermonPlayButton, SermonTimeLeft, NowPlaying }
}
let ui: Awaited<ReturnType<typeof load>>

/** A sermon's card: its play button, and its details with the time left */
const card = (src = SRC, title = TITLE, href = '/sermons/babylon') =>
  createElement(
    'div',
    { 'data-sermon-card': '', 'data-testid': title },
    createElement(ui.SermonPlayButton, { duration: 1500, href, speaker: 'Dan Smith', src, title }),
    createElement(
      'p',
      null,
      createElement(ui.SermonTimeLeft, {
        fallback: '25 min',
        href,
        speaker: 'Dan Smith',
        src,
        title,
      }),
    ),
  )

/** A page of the site, as the layout makes it: its content, then the bar */
const site = (content: ReactNode) =>
  createElement(
    'div',
    null,
    createElement('main', { id: 'main-content', tabIndex: -1 }, content),
    createElement(ui.NowPlaying),
  )

const bar = () => screen.queryByRole('region', { name: 'Now playing' })
const inBar = () => within(bar()!)
const slider = () => inBar().getByRole('slider', { name: `Position in ${TITLE}` })
const inCard = (title = TITLE) => within(screen.getByTestId(title))
/** The words on the screen, without what only screen readers hear or what only takes up room */
const visible = (element: Element | null | undefined) => {
  const copy = element?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('.sr-only, .invisible, [hidden]').forEach((hidden) => hidden.remove())
  return copy?.textContent?.replace(/\u00a0/g, ' ')
}
const details = (title = TITLE) => visible(screen.getByTestId(title).querySelector('p'))
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')
/** Moves the keyboard to `element`, as the Tab key does (a click or a script's focus() isn't it) */
const tabTo = (element: HTMLElement) => {
  fireEvent.keyDown(document.activeElement ?? document.body, { key: 'Tab' })
  act(() => element.focus())
}

/** Plays the sermon from its card, and on to `seconds` */
const playFromCard = (seconds = 378) => {
  fireEvent.click(inCard().getByRole('button', { name: `Play ${TITLE}` }))
  FakeAudio.last.playTo(seconds)
}

describe('the now-playing bar', () => {
  beforeEach(async () => {
    vi.resetModules()
    localStorage.clear()
    vi.stubGlobal('Audio', FakeAudio)
    ui = await load()
  })
  afterEach(() => {
    cleanup()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('isn’t there until a sermon plays, and never in the server’s HTML', () => {
    expect(renderToString(site(card()))).not.toContain('Now playing')
    render(site(card()))
    expect(bar()).toBeNull()
  })

  it('appears at a sermon’s first play: its title, linking to its page, and its speaker', () => {
    render(site(card()))
    playFromCard()
    expect(bar()).toBeTruthy()
    expect(inBar().getByRole('link', { name: TITLE }).getAttribute('href')).toBe('/sermons/babylon')
    expect(inBar().getByText('Dan Smith')).toBeTruthy()
    // The cards' own play button, named and drawn as theirs, ring and all
    const button = inBar().getByRole('button', { name: `Pause ${TITLE}` })
    expect(button.hasAttribute('data-play-button')).toBe(true)
    expect(button.querySelector('[data-ring]')).toBeTruthy()
  })

  it('stays as the visitor goes to another page, and pauses and plays from there', () => {
    const { rerender } = render(site(card()))
    playFromCard()
    // Another page, without the sermon on it
    rerender(site(createElement('p', null, 'About us')))
    expect(bar()).toBeTruthy()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    expect(FakeAudio.last.paused).toBe(true)
    fireEvent.click(inBar().getByRole('button', { name: `Resume ${TITLE} at 6:18` }))
    expect(FakeAudio.last.paused).toBe(false)
    expect(FakeAudio.last.currentTime).toBe(378)
  })

  it('shows the time played and left, and the slider says where it is', () => {
    render(site(card()))
    playFromCard()
    expect(slider().getAttribute('aria-valuetext')).toBe('6:18 of 25:00')
    expect(visible(slider().parentElement)).toBe('6:18−18:42')
    expect(slider().parentElement?.textContent).toContain('18:42 left')
    FakeAudio.last.playTo(379)
    expect(slider().getAttribute('aria-valuetext')).toBe('6:19 of 25:00')
  })

  it('goes where the slider is let go, not while it’s dragged', () => {
    render(site(card()))
    playFromCard()
    fireEvent.input(slider(), { target: { value: '600' } })
    // Dragging: the slider and its times move, the sermon doesn't
    expect(slider().getAttribute('aria-valuetext')).toBe('10:00 of 25:00')
    expect(FakeAudio.last.currentTime).toBe(378)
    // Let go (or a key pressed): it goes there
    fireEvent.change(slider(), { target: { value: '600' } })
    expect(FakeAudio.last.currentTime).toBe(600)
    expect(FakeAudio.last.paused).toBe(false)
    FakeAudio.last.playTo(601)
    expect(slider().getAttribute('aria-valuetext')).toBe('10:01 of 25:00')
  })

  it('skips back 15 seconds and forward 30, within the sermon', () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: 'Back 15 seconds' }))
    expect(FakeAudio.last.currentTime).toBe(363)
    fireEvent.click(inBar().getByRole('button', { name: 'Forward 30 seconds' }))
    expect(FakeAudio.last.currentTime).toBe(393)
    FakeAudio.last.playTo(10)
    fireEvent.click(inBar().getByRole('button', { name: 'Back 15 seconds' }))
    expect(FakeAudio.last.currentTime).toBe(0)
    FakeAudio.last.playTo(1490)
    fireEvent.click(inBar().getByRole('button', { name: 'Forward 30 seconds' }))
    expect(FakeAudio.last.currentTime).toBe(1500)
  })

  it('skips a paused sermon without playing it', () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    fireEvent.click(inBar().getByRole('button', { name: 'Forward 30 seconds' }))
    expect(FakeAudio.last.currentTime).toBe(408)
    expect(FakeAudio.last.paused).toBe(true)
    expect(details()).toBe('18:12 left')
  })

  // Dragged past 10:00, the slider used to get narrower and jump about under the mouse
  it('keeps room for the longest time on both sides, so the slider stays put', () => {
    render(site(card()))
    playFromCard(599)
    const room = () =>
      [...slider().parentElement!.querySelectorAll('.invisible')].map((held) => held.textContent)
    expect(visible(slider().parentElement)).toBe('9:59−15:01')
    expect(room()).toEqual(['25:00', '−25:00'])
    FakeAudio.last.playTo(600)
    expect(visible(slider().parentElement)).toBe('10:00−15:00')
    expect(room()).toEqual(['25:00', '−25:00'])
  })

  it('starts over from 0:00, playing, even once finished', () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    fireEvent.click(inBar().getByRole('button', { name: 'Start over' }))
    expect(FakeAudio.last.currentTime).toBe(0)
    expect(FakeAudio.last.paused).toBe(false)

    FakeAudio.last.playTo(1490)
    FakeAudio.last.finish()
    expect(bar()).toBeTruthy()
    fireEvent.click(inBar().getByRole('button', { name: 'Start over' }))
    expect(FakeAudio.last.currentTime).toBe(0)
    expect(FakeAudio.last.paused).toBe(false)
    expect(FakeAudio.last.played).toEqual([SRC, SRC, SRC])
  })

  it('closes: the sermon stops, its place is kept for Resume, and the bar goes', () => {
    render(site(card()))
    playFromCard()
    const closeButton = inBar().getByRole('button', { name: 'Close player' })
    closeButton.focus()
    fireEvent.click(closeButton)

    expect(bar()).toBeNull()
    expect(FakeAudio.last.paused).toBe(true)
    // Unloaded, so the system's media controls let it go
    expect(FakeAudio.last.src).toBe('')
    expect(FakeAudio.last.load).toHaveBeenCalled()
    expect(stored()).toEqual({ v: 1, s: [[ID, 378, 1500]] })
    // The keyboard goes to the page, not nowhere
    expect(document.activeElement?.id).toBe('main-content')

    // The card offers Resume, which carries on from there, and the bar comes back
    expect(details()).toBe('18 min left · Resume')
    fireEvent.click(inCard().getByText('Resume', { selector: 'button' }))
    expect(bar()).toBeTruthy()
    expect(FakeAudio.last.src).toBe(SRC)
    FakeAudio.last.duration = 1500
    FakeAudio.last.fire('loadedmetadata')
    expect(FakeAudio.last.currentTime).toBe(378)
  })

  // Paused, dragged back to the start and closed, it still offered Resume where it was before
  it('starts from the beginning next time once taken back there and closed', async () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 378, 1500]] })
    // Dragged back to the start, and let go
    fireEvent.input(slider(), { target: { value: '0' } })
    fireEvent.change(slider(), { target: { value: '0' } })
    fireEvent.click(inBar().getByRole('button', { name: 'Close player' }))
    expect(stored()).toEqual({ v: 1, s: [] })
    // As if never started: Play and its length, with no Resume or time left
    expect(inCard().getByRole('button', { name: `Play ${TITLE}` })).toBeTruthy()
    expect(details()).toBe('25 min')

    // The next visit, too
    cleanup()
    vi.resetModules()
    ui = await load()
    render(site(card()))
    expect(inCard().getByRole('button', { name: `Play ${TITLE}` })).toBeTruthy()
    expect(details()).toBe('25 min')
  })

  it('starts from the beginning next time once started over and closed a few seconds in', () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: 'Start over' }))
    FakeAudio.last.playTo(4)
    fireEvent.click(inBar().getByRole('button', { name: 'Close player' }))
    expect(stored()).toEqual({ v: 1, s: [] })
    expect(details()).toBe('25 min')
  })

  it('starts from the beginning next time once the Home key takes it there and the page is left', () => {
    // The handler this player adds, called directly: earlier tests' players are listening too
    const onWindow = vi.spyOn(window, 'addEventListener')
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    tabTo(slider())
    fireEvent.keyDown(slider(), { key: 'Home' })
    // The browser moves the slider to its start, and says so with a change event
    fireEvent.change(slider(), { target: { value: '0' } })
    expect(FakeAudio.last.currentTime).toBe(0)
    expect(FakeAudio.last.paused).toBe(true)
    // Leaving the site, or reloading
    const pagehide = onWindow.mock.calls.find(([name]) => name === 'pagehide')?.[1] as () => void
    pagehide()
    expect(stored()).toEqual({ v: 1, s: [] })
  })

  it('goes on remembering the place a listen gets back to', () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    fireEvent.change(slider(), { target: { value: '0' } })
    FakeAudio.last.fire('seeked')
    expect(stored()).toEqual({ v: 1, s: [] })
    FakeAudio.last.play()
    FakeAudio.last.playTo(42)
    fireEvent.click(inBar().getByRole('button', { name: 'Close player' }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 42, 1500]] })
    expect(details()).toBe('24 min left · Resume')
  })

  it('remembers nothing of a click by mistake, which leaves a finished sermon Played', () => {
    render(site(card()))
    playFromCard(4)
    fireEvent.click(inBar().getByRole('button', { name: 'Close player' }))
    expect(stored()).toBeNull()
    expect(details()).toBe('25 min')

    localStorage.setItem(STORAGE_KEY, JSON.stringify({ v: 1, s: [[ID, 1500, 1500]] }))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: STORAGE_KEY }))
    })
    expect(details()).toBe('Played')
    playFromCard(4)
    fireEvent.click(inBar().getByRole('button', { name: 'Close player' }))
    expect(stored()).toEqual({ v: 1, s: [[ID, 1500, 1500]] })
    expect(details()).toBe('Played')
  })

  it('switches to another sermon started anywhere', () => {
    render(
      site(
        createElement(
          'div',
          null,
          card(),
          card('/sermons/audio/grace.mp3', 'Grace', '/sermons/grace'),
        ),
      ),
    )
    playFromCard()
    fireEvent.click(inCard('Grace').getByRole('button', { name: 'Play Grace' }))
    expect(inBar().getByRole('link', { name: 'Grace' }).getAttribute('href')).toBe('/sermons/grace')
    expect(inBar().getByRole('button', { name: 'Pause Grace' })).toBeTruthy()
    expect(inBar().queryByText(TITLE)).toBeNull()
    // The play button, and Resume in its details
    expect(inCard().getAllByRole('button', { name: `Resume ${TITLE} at 6:18` })).toHaveLength(2)
  })

  it('isn’t there after a full page load, where the card offers Resume instead', async () => {
    render(site(card()))
    playFromCard()
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    cleanup()
    vi.resetModules()
    ui = await load()
    render(site(card()))
    expect(bar()).toBeNull()
    expect(details()).toBe('18 min left · Resume')
  })

  // Screen readers read out a focused slider's value whenever it changes: every second, as it was
  it('moves the slider on only once a minute while the keyboard is on it', () => {
    render(site(card()))
    playFromCard()
    tabTo(slider())
    for (let time = 379; time < 438; time++) FakeAudio.last.playTo(time)
    expect(slider().getAttribute('aria-valuetext')).toBe('6:18 of 25:00')
    expect((slider() as HTMLInputElement).value).toBe('378')
    // The times beside it still count every second
    expect(visible(slider().parentElement)).toBe('7:17−17:43')
    FakeAudio.last.playTo(438)
    expect(slider().getAttribute('aria-valuetext')).toBe('7:18 of 25:00')

    // A key moves it from where the sermon really is, and it says so at once
    FakeAudio.last.playTo(450)
    fireEvent.keyDown(slider(), { key: 'ArrowRight' })
    expect((slider() as HTMLInputElement).value).toBe('450')
    fireEvent.change(slider(), { target: { value: '451' } })
    expect(FakeAudio.last.currentTime).toBe(451)
    expect(slider().getAttribute('aria-valuetext')).toBe('7:31 of 25:00')

    // Taken back (by a media key), it says so at once too
    FakeAudio.last.playTo(300)
    expect(slider().getAttribute('aria-valuetext')).toBe('5:00 of 25:00')

    // Paused (by a media key), it's exact, and it's held from there once it plays again
    FakeAudio.last.playTo(310)
    FakeAudio.last.pause()
    expect(slider().getAttribute('aria-valuetext')).toBe('5:10 of 25:00')
    FakeAudio.last.play()
    FakeAudio.last.playTo(311)
    expect(slider().getAttribute('aria-valuetext')).toBe('5:10 of 25:00')

    // Away from it, it follows the sermon every second again
    tabTo(inBar().getByRole('button', { name: 'Start over' }))
    FakeAudio.last.playTo(312)
    expect(slider().getAttribute('aria-valuetext')).toBe('5:12 of 25:00')
  })

  it('moves the slider every second with the mouse or a finger on it', () => {
    render(site(card()))
    playFromCard()
    // A click's focus, not the keyboard's: jsdom calls every focus :focus-visible, as browsers don't
    const matches = Element.prototype.matches
    vi.spyOn(slider(), 'matches').mockImplementation(function (this: Element, selector) {
      return selector !== ':focus-visible' && matches.call(this, selector)
    })
    act(() => slider().focus())
    FakeAudio.last.playTo(379)
    expect(slider().getAttribute('aria-valuetext')).toBe('6:19 of 25:00')
  })

  // Inside the paragraph that cut a long title short, the link's focus outline was cut off too
  it('keeps its title link’s focus outline clear of anything that clips it', () => {
    render(site(card()))
    playFromCard()
    const link = inBar().getByRole('link', { name: TITLE })
    // The link cuts a long title short itself
    expect(link.classList.contains('truncate')).toBe(true)
    for (let parent = link.parentElement; parent; parent = parent.parentElement) {
      expect(parent.className).not.toMatch(/\b(truncate|overflow-(hidden|clip))\b/)
      if (parent === bar()) break
    }
  })

  it('names every control for what it does, in an order that follows the bar', () => {
    render(site(card()))
    playFromCard()
    const names = inBar()
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent)
    expect(names).toEqual([
      `Pause ${TITLE}`,
      'Back 15 seconds',
      'Forward 30 seconds',
      'Start over',
      'Playback speed, 1×',
      'Close player',
    ])
    expect(slider().tagName).toBe('INPUT')
    expect(slider().getAttribute('type')).toBe('range')
  })

  it('says when the sermon finishes in the one polite live region, never the time as it passes', () => {
    vi.useFakeTimers()
    try {
      render(site(card()))
      playFromCard()
      const status = () => document.querySelectorAll('[role="status"]')
      for (let time = 379; time < 400; time++) FakeAudio.last.playTo(time)
      act(() => vi.advanceTimersByTime(1000))
      expect(status()).toHaveLength(1)
      expect(status()[0].textContent).toBe('')
      expect(bar()?.querySelector('[aria-live], [role="status"]')).toBeNull()
      FakeAudio.last.finish()
      act(() => vi.advanceTimersByTime(1000))
      expect(status()[0].textContent).toBe(`${TITLE} has finished.`)
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('the lock screen and media keys (the Media Session API)', () => {
  type Handler = (details: Partial<MediaSessionActionDetails>) => void
  let session: {
    metadata: unknown
    playbackState: string
    handlers: Map<string, Handler>
    setActionHandler: ReturnType<typeof vi.fn>
    setPositionState: ReturnType<typeof vi.fn>
  }
  const press = (action: string, details: Partial<MediaSessionActionDetails> = {}) =>
    act(() => {
      session.handlers.get(action)!({ action: action as MediaSessionAction, ...details })
    })
  const position = () => session.setPositionState.mock.lastCall?.[0]

  beforeEach(async () => {
    vi.resetModules()
    localStorage.clear()
    vi.stubGlobal('Audio', FakeAudio)
    vi.stubGlobal(
      'MediaMetadata',
      class {
        constructor(init: MediaMetadataInit) {
          Object.assign(this, init)
        }
      },
    )
    session = {
      metadata: null,
      playbackState: 'none',
      handlers: new Map(),
      setActionHandler: vi.fn((action: string, handler: Handler) => {
        session.handlers.set(action, handler)
      }),
      setPositionState: vi.fn(),
    }
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session })
    ui = await load()
  })
  afterEach(() => {
    cleanup()
    document.body.innerHTML = ''
    Reflect.deleteProperty(navigator, 'mediaSession')
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('names the sermon, its speaker and the church, with the site’s icon', () => {
    render(site(card()))
    playFromCard()
    expect(session.metadata).toEqual({
      title: TITLE,
      artist: 'Dan Smith',
      album: 'Coloma Bible Church',
      artwork: [{ src: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
    })
    expect(session.playbackState).toBe('playing')
    expect([...session.handlers.keys()].sort()).toEqual([
      'pause',
      'play',
      'seekbackward',
      'seekforward',
      'seekto',
      'stop',
    ])
  })

  it('keeps the system’s position current as it plays, pauses and seeks', () => {
    render(site(card()))
    playFromCard()
    expect(position()).toEqual({ duration: 1500, playbackRate: 1, position: 0 })
    fireEvent.change(slider(), { target: { value: '600' } })
    expect(position()).toEqual({ duration: 1500, playbackRate: 1, position: 600 })
    fireEvent.click(inBar().getByRole('button', { name: `Pause ${TITLE}` }))
    expect(session.playbackState).toBe('paused')
  })

  // The system counts on from the position it was given: from when the play button was pressed, it
  // ran ahead of the audio by however long it took to load, and by every stall after
  it('tells the system where it is once it really plays, after loading or a stall', () => {
    render(site(card()))
    playFromCard()
    FakeAudio.last.currentTime = 400
    FakeAudio.last.fire('playing')
    expect(position()).toEqual({ duration: 1500, playbackRate: 1, position: 400 })
  })

  // Only the bar's own Close moved the keyboard out of the bar, which left it nowhere
  it('moves the keyboard to the page when Stop closes the bar it was in', () => {
    render(site(card()))
    playFromCard()
    inBar().getByRole('button', { name: 'Back 15 seconds' }).focus()
    press('stop')
    expect(bar()).toBeNull()
    expect(document.activeElement?.id).toBe('main-content')
  })

  it('answers the media keys and lock screen buttons', () => {
    render(site(card()))
    playFromCard()
    press('pause')
    expect(FakeAudio.last.paused).toBe(true)
    expect(inBar().getByRole('button', { name: `Resume ${TITLE} at 6:18` })).toBeTruthy()
    press('play')
    expect(FakeAudio.last.paused).toBe(false)

    press('seekbackward')
    expect(FakeAudio.last.currentTime).toBe(363)
    press('seekforward')
    expect(FakeAudio.last.currentTime).toBe(393)
    // The system can ask for its own step
    press('seekforward', { seekOffset: 10 })
    expect(FakeAudio.last.currentTime).toBe(403)
    press('seekto', { seekTime: 900 })
    expect(FakeAudio.last.currentTime).toBe(900)
    expect(slider().getAttribute('aria-valuetext')).toBe('15:00 of 25:00')

    // Stop is the bar's Close
    press('stop')
    expect(bar()).toBeNull()
    expect(FakeAudio.last.paused).toBe(true)
    expect(stored()).toEqual({ v: 1, s: [[ID, 900, 1500]] })
    expect(session.metadata).toBeNull()
    expect(session.playbackState).toBe('none')
    // With nothing loaded, play does nothing
    const played = FakeAudio.last.played.length
    press('play')
    expect(FakeAudio.last.played).toHaveLength(played)
    expect(bar()).toBeNull()
  })

  it('plays on without it where the browser hasn’t one', async () => {
    Reflect.deleteProperty(navigator, 'mediaSession')
    vi.resetModules()
    ui = await load()
    render(site(card()))
    playFromCard()
    expect(bar()).toBeTruthy()
    expect(session.setActionHandler).not.toHaveBeenCalled()
  })
})

describe('the seek slider’s look', () => {
  const css = readFileSync(path.resolve(process.cwd(), 'src/app/(frontend)/globals.css'), 'utf8')
  /** The rules inside each `@media (forced-colors: active)` block */
  const forcedColors = [...css.matchAll(/@media \(forced-colors: active\) \{([\s\S]*?)\n\}/g)]
    .map(([, rules]) => rules)
    .join('\n')
  const rule = (rules: string, selector: string) =>
    rules.match(
      new RegExp(`(?:^|\\n)\\s*${selector.replace(/[.:()]/g, '\\$&')} \\{([^}]*)\\}`),
    )?.[1]

  // High contrast mode draws backgrounds in its own colors and gradients not at all, which left no
  // track, fill or thumb to see
  it('is drawn in the system’s colors in high contrast mode', () => {
    for (const part of [
      '.seek-slider::-webkit-slider-runnable-track',
      '.seek-slider::-webkit-slider-thumb',
      '.seek-slider::-moz-range-track',
      '.seek-slider::-moz-range-progress',
      '.seek-slider::-moz-range-thumb',
    ]) {
      const declarations = rule(forcedColors, part)
      expect(declarations, part).toMatch(/background: [^;]*\b(Highlight|CanvasText)\b/)
      expect(declarations, part).toContain('forced-color-adjust: none')
    }
    expect(rule(forcedColors, '.seek-slider::-webkit-slider-runnable-track')).toMatch(
      /Highlight var\(--played, 0%\),\s*CanvasText var\(--played, 0%\)/,
    )
  })

  // The focus outline, outside the slider, covered the tops of the times under it
  it('draws its focus outline inside itself, clear of the times under it', () => {
    expect(rule(css, '.seek-slider:focus-visible')).toContain('outline-offset: -3px')
    // And the thumb stays inside it at either end
    expect(rule(css, '.seek-slider')).toContain('padding-inline: 4px')
  })
})
