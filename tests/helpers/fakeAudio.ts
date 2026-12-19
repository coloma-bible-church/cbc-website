import { act } from '@testing-library/react'
import { vi } from 'vitest'

/**
 * The browser's audio element, as far as the sermon player (src/components/Sermons/player.ts) uses
 * it; the tests move it along by hand. Stub it in with vi.stubGlobal('Audio', FakeAudio).
 */
export class FakeAudio extends EventTarget {
  static last: FakeAudio
  preload = ''
  paused = true
  ended = false
  error: { code: number } | null = null
  duration = NaN
  currentTime = 0
  playbackRate = 1
  defaultPlaybackRate = 1
  played: string[] = []
  #src = ''
  constructor() {
    super()
    FakeAudio.last = this
  }
  get src() {
    return this.#src
  }
  // A new recording starts from nothing, as the browser's load does
  set src(value: string) {
    this.#src = value
    this.#empty()
  }
  #empty() {
    // Loading a source resets the rate to the default, as the browser's load does
    Object.assign(this, {
      paused: true,
      ended: false,
      error: null,
      duration: NaN,
      currentTime: 0,
      playbackRate: this.defaultPlaybackRate,
    })
  }
  removeAttribute(name: string) {
    if (name === 'src') this.#src = ''
  }
  load = vi.fn(() => this.#empty())
  play = vi.fn(() => {
    this.paused = false
    this.ended = false
    this.played.push(this.#src)
    this.fire('play')
    return Promise.resolve()
  })
  pause = vi.fn(() => {
    if (this.paused) return
    this.paused = true
    this.fire('pause')
  })
  fire(type: string) {
    act(() => {
      this.dispatchEvent(new Event(type))
    })
  }
  /** Loads the recording's length, then plays on to `seconds` */
  playTo(seconds: number, duration = 1500) {
    if (Number.isNaN(this.duration)) {
      this.duration = duration
      this.fire('loadedmetadata')
    }
    this.currentTime = seconds
    this.fire('timeupdate')
  }
  finish() {
    this.currentTime = this.duration
    this.paused = true
    this.ended = true
    this.fire('pause')
    this.fire('ended')
  }
}
