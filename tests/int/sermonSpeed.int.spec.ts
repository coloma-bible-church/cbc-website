import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAudio } from '../helpers/fakeAudio'

const track = (n: number) => ({
  src: `/sermons/audio/4f1c2b3a-1111-4222-8333-94445555666${n}.mp3`,
  title: `Sermon ${n}`,
  duration: 1500,
})

let player: typeof import('@/components/Sermons/player')
let ui: typeof import('@/components/Sermons/SermonControls')

const speedButton = () => screen.getByRole('button', { name: /^Playback speed, / })
const open = () => {
  fireEvent.click(speedButton())
  return screen.getByRole('menu')
}

describe('the playback speed menu', () => {
  beforeEach(async () => {
    vi.resetModules()
    localStorage.clear()
    vi.stubGlobal('Audio', FakeAudio)
    player = await import('@/components/Sermons/player')
    ui = await import('@/components/Sermons/SermonControls')
    render(createElement(ui.SermonControls, { track: track(1) }))
  })
  afterEach(() => {
    cleanup()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('is a menu button that screen readers hear as the speed', () => {
    const button = speedButton()
    expect(screen.getByRole('button', { name: 'Playback speed, 1 times' })).toBe(button)
    expect(button.getAttribute('aria-haspopup')).toBe('menu')
    expect(button.getAttribute('aria-expanded')).toBe('false')
    expect(button.textContent).toContain('1×')
    act(() => player.setSpeed(1.25))
    expect(screen.getByRole('button', { name: 'Playback speed, 1.25 times' })).toBe(speedButton())
  })

  it('opens a menu of six speeds with the current one marked, focused', () => {
    const menu = open()
    expect(speedButton().getAttribute('aria-expanded')).toBe('true')
    const items = within(menu).getAllByRole('menuitemradio')
    expect(items.map((item) => item.textContent)).toEqual([
      '0.75×0.75 times',
      '✓1×1 times',
      '1.25×1.25 times',
      '1.5×1.5 times',
      '1.75×1.75 times',
      '2×2 times',
    ])
    expect(document.activeElement).toBe(items[1])
  })

  it('moves with the arrow keys, wrapping, and Home and End', () => {
    const items = within(open()).getAllByRole('menuitemradio')
    fireEvent.keyDown(items[1]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[2])
    fireEvent.keyDown(items[2]!, { key: 'End' })
    expect(document.activeElement).toBe(items[5])
    fireEvent.keyDown(items[5]!, { key: 'ArrowDown' })
    expect(document.activeElement).toBe(items[0])
    fireEvent.keyDown(items[0]!, { key: 'ArrowUp' })
    expect(document.activeElement).toBe(items[5])
    fireEvent.keyDown(items[5]!, { key: 'Home' })
    expect(document.activeElement).toBe(items[0])
  })

  it('opens from the arrow keys on the button', () => {
    fireEvent.keyDown(speedButton(), { key: 'ArrowUp' })
    const items = within(screen.getByRole('menu')).getAllByRole('menuitemradio')
    expect(document.activeElement).toBe(items[5])
  })

  it('picks with Enter or Space (a button click), closes and returns to the button', () => {
    const items = within(open()).getAllByRole('menuitemradio')
    fireEvent.keyDown(items[1]!, { key: 'ArrowDown' })
    // Enter and Space on a button are its click
    fireEvent.click(items[2]!)
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(speedButton())
    expect(screen.getByRole('button', { name: 'Playback speed, 1.25 times' })).toBe(speedButton())
    expect(speedButton().getAttribute('aria-expanded')).toBe('false')
    expect(within(open()).getByRole('menuitemradio', { checked: true }).textContent).toContain(
      '1.25',
    )
  })

  it('closes with Escape and returns to the button without changing the speed', () => {
    const items = within(open()).getAllByRole('menuitemradio')
    fireEvent.keyDown(items[1]!, { key: 'Escape' })
    expect(screen.queryByRole('menu')).toBeNull()
    expect(document.activeElement).toBe(speedButton())
    expect(screen.getByRole('button', { name: 'Playback speed, 1 times' })).toBe(speedButton())
  })

  it('closes on a click elsewhere', () => {
    open()
    fireEvent.pointerDown(document.body)
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('changes the audio, and a sermon started after keeps the speed', () => {
    act(() => player.toggle(track(1)))
    const first = FakeAudio.last
    first.playTo(10)
    fireEvent.click(within(open()).getByRole('menuitemradio', { name: '1.5 times' }))
    expect(first.playbackRate).toBe(1.5)
    expect(first.defaultPlaybackRate).toBe(1.5)
    act(() => player.toggle(track(2)))
    expect(FakeAudio.last).toBe(first)
    expect(first.src).toBe(track(2).src)
    expect(first.playbackRate).toBe(1.5)
    expect(screen.getByRole('button', { name: 'Playback speed, 1.5 times' })).toBe(speedButton())
  })

  it('applies a speed chosen before anything played, to the first sermon', () => {
    fireEvent.click(within(open()).getByRole('menuitemradio', { name: '2 times' }))
    act(() => player.toggle(track(1)))
    expect(FakeAudio.last.playbackRate).toBe(2)
  })

  it('starts a new visit at 1×, and stores nothing', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    fireEvent.click(within(open()).getByRole('menuitemradio', { name: '1.75 times' }))
    expect(setItem.mock.calls.filter(([key]) => /speed|rate/i.test(String(key)))).toEqual([])
    expect(JSON.stringify({ ...localStorage })).not.toMatch(/1\.75|speed|rate/i)
    expect(JSON.stringify({ ...sessionStorage })).not.toMatch(/1\.75|speed|rate/i)
    expect(document.cookie).toBe('')
    // A full page load: a fresh player
    cleanup()
    vi.resetModules()
    player = await import('@/components/Sermons/player')
    ui = await import('@/components/Sermons/SermonControls')
    render(createElement(ui.SermonControls, { track: track(1) }))
    expect(screen.getByRole('button', { name: 'Playback speed, 1 times' })).toBe(speedButton())
  })

  it('tells the lock screen the new rate', () => {
    const setPositionState = vi.fn()
    vi.stubGlobal('MediaMetadata', class {})
    Object.defineProperty(navigator, 'mediaSession', {
      configurable: true,
      value: { setActionHandler: vi.fn(), setPositionState },
    })
    act(() => player.toggle(track(1)))
    FakeAudio.last.playTo(10)
    fireEvent.click(within(open()).getByRole('menuitemradio', { name: '1.25 times' }))
    expect(setPositionState).toHaveBeenLastCalledWith(
      expect.objectContaining({ playbackRate: 1.25 }),
    )
    Reflect.deleteProperty(navigator, 'mediaSession')
  })
})
