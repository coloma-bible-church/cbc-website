import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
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
/** The words on the screen, without what only screen readers hear */
const visible = (element: Element | null | undefined) => {
  const copy = element?.cloneNode(true) as Element | undefined
  copy?.querySelectorAll('.sr-only, [hidden]').forEach((hidden) => hidden.remove())
  return copy?.textContent?.replace(/\u00a0/g, ' ')
}
const details = (title = TITLE) => visible(screen.getByTestId(title).querySelector('p'))
const stored = () => JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null')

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
