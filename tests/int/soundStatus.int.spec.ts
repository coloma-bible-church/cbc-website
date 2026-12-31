// @vitest-environment node
// What the admin and the batch say about a cleaned-up copy, and the times they read
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  copyTrim,
  doneLine,
  keptWarning,
  loudnessLine,
  parseClock,
  secondsLeft,
  soundState,
  spokenTime,
  statusLine,
  timeLeftLine,
  unsavedWarning,
} from '@/sermons/sound/status'

const NOW = Date.parse('2026-12-22T19:00:00Z')
const later = (minutes: number) => new Date(NOW + minutes * 60_000).toISOString()

const cleaned = {
  file: 'cleaned/a.mp3',
  madeFrom: '1|folder/sermon.mp3|100|-',
  loudnessBefore: -35.53,
  loudnessAfter: -19.02,
  noiseReduced: true,
}
const say = (recording: Parameters<typeof statusLine>[0], anotherRunning = false) =>
  statusLine(recording, { anotherRunning, now: NOW })

describe('the state of a recording’s copy', () => {
  it('is worked out from its fields, running first', () => {
    const state = (cleaning: object, copy = {}) => soundState({ cleaning, cleaned: copy }, NOW)
    expect(state({ due: true, error: 'x', runningUntil: later(1) })).toBe('running')
    expect(state({ due: false, runningUntil: later(1) })).toBe('running')
    expect(state({ due: true, error: 'x', runningUntil: later(-1) })).toBe('failed')
    expect(state({ due: true }, cleaned)).toBe('waiting')
    expect(state({ due: false }, cleaned)).toBe('done')
    expect(state({})).toBe('not cleaned')
  })
})

describe('the Done line', () => {
  it('says in plain words what was done, with the numbers apart', () => {
    expect(doneLine(cleaned)).toBe(
      'Made louder, to match other podcasts. Quiet parts brought up. Background noise reduced.',
    )
    expect(loudnessLine(cleaned)).toBe('Loudness: -35.5 before, -19 now (LUFS).')
    expect(doneLine({ ...cleaned, loudnessBefore: -14.2, noiseReduced: false })).toBe(
      'Made quieter, to match other podcasts. Quiet parts brought up.',
    )
    expect(doneLine({ ...cleaned, loudnessBefore: -19.4, noiseReduced: false })).toBe(
      'Already as loud as other podcasts. Quiet parts brought up.',
    )
  })

  it('doesn’t claim that a copy still quieter than podcasts matches them', () => {
    const quiet = { ...cleaned, loudnessBefore: -23.3, loudnessAfter: -36.5, noiseReduced: false }
    expect(doneLine(quiet)).toBe(
      'Still quieter than other podcasts, because it has some very loud moments. Quiet parts brought up.',
    )
    expect(doneLine({ ...quiet, loudnessAfter: -20.5 })).toMatch(/to match other podcasts/)
  })

  it.each([
    ['65-2900', 'Starts at 1:05 and ends at 48:20.'],
    ['65-', 'Starts at 1:05.'],
    ['-2900', 'Ends at 48:20.'],
  ])('ends with the trim %s the copy was made with', (trim, words) => {
    const madeFrom = `1|folder/a - b|c.mp3|100|${trim}`
    expect(doneLine({ ...cleaned, madeFrom }).endsWith(`reduced. ${words}`)).toBe(true)
  })

  it('reads the trim from what a copy was made from', () => {
    expect(copyTrim('1|a.mp3|5|65.5-')).toEqual({ start: 65.5 })
    expect(copyTrim(null)).toEqual({})
  })
})

describe('the status line', () => {
  it('says when a try that was cut short starts again', () => {
    const cleaning = { due: true, tries: 1, nextTryAt: '2026-12-22T21:57:00Z' }
    for (const anotherRunning of [false, true]) {
      expect(say({ cleaning }, anotherRunning)).toBe(
        'Waiting to be cleaned up. It starts again soon after 4:57\u00a0pm. You don’t need to wait to publish: the website plays the original until then.',
      )
    }
    expect(say({ cleaning, cleaned })).toContain('new start and end. It starts again soon after')
    expect(say({ cleaning: { ...cleaning, nextTryAt: later(-1) } })).toContain(
      'It usually starts right away',
    )
  })

  it('doesn’t say that of a recording just saved, which is left to a browser for a moment', () => {
    const cleaning = { due: true, tries: 0, nextTryAt: later(0.25) }
    expect(say({ cleaning })).toMatch(
      /^Waiting to be cleaned up\. It usually starts right away and takes a few minutes\./,
    )
    expect(say({ cleaning, cleaned })).toContain('It usually starts right away')
  })

  it('says a copy is waiting, or waiting its turn', () => {
    expect(say({ cleaning: { due: true } })).toBe(
      'Waiting to be cleaned up. It usually starts right away and takes a few minutes. You don’t need to wait to publish: the website plays the original until then.',
    )
    expect(say({ cleaning: { due: true }, cleaned })).toBe(
      'Waiting to be made again with the new start and end. It usually starts right away and takes a few minutes. The website plays the last copy until then.',
    )
    expect(say({ cleaning: { due: true } }, true)).toBe(
      'Waiting for another recording to finish. They’re done one at a time, newest first. You don’t need to wait to publish: the website plays the original until then.',
    )
    expect(say({ cleaning: { due: true }, cleaned }, true)).toBe(
      'Waiting for another recording to finish. They’re done one at a time, newest first. The website plays the last copy until then.',
    )
  })

  it('says a copy is being made', () => {
    const cleaning = { due: true, runningUntil: later(5) }
    expect(say({ cleaning })).toBe(
      'Being cleaned up now. It usually takes a few minutes. The website plays the original until it’s done.',
    )
    expect(say({ cleaning, cleaned })).toContain('The website plays the last copy until it’s done.')
  })

  it('says a copy is being made on this device, whatever the website last said', () => {
    const here = (recording: Parameters<typeof statusLine>[0]) =>
      statusLine(recording, { onThisDevice: true, now: NOW })
    const line =
      'Being cleaned up on this device. It usually takes a few minutes. You can close this page: the website will finish it.'
    const cleaning = { due: true }
    expect(here({ cleaning })).toBe(`${line} The website plays the original until it’s done.`)
    expect(here({ cleaning, cleaned })).toBe(
      `${line} The website plays the last copy until it’s done.`,
    )
    expect(here({ cleaning, sound: { useOriginal: true } })).toBe(
      `${line} The website plays the original, as ticked below.`,
    )
  })

  it('says why it failed and when it tries again, in Coloma’s time', () => {
    const cleaning = {
      due: true,
      error: 'The file couldn’t be read as a recording.',
      nextTryAt: '2026-12-22T20:40:00Z',
    }
    expect(say({ cleaning })).toBe(
      'Couldn’t be cleaned up. The file couldn’t be read as a recording. The website plays the original, and tries again by itself soon after 3:40\u00a0pm.',
    )
    expect(say({ cleaning, cleaned })).toContain('The website plays the last copy, and tries again')
    expect(say({ cleaning: { ...cleaning, nextTryAt: later(-1) } })).toContain('within 5 minutes.')
  })

  it('says what was done, or that nothing was', () => {
    expect(say({ cleaned })).toBe(doneLine(cleaned))
    expect(say({})).toBe('Not cleaned up yet. The website plays the original.')
  })

  it('says the website plays the original when that’s ticked', () => {
    const sound = { useOriginal: true }
    const ticked = 'The website plays the original, as ticked below.'
    expect(say({ sound, cleaned })).toBe(`${doneLine(cleaned)} ${ticked}`)
    expect(say({ sound })).toBe(`Not cleaned up yet. ${ticked}`)
    for (const cleaning of [
      { due: true },
      { due: true, runningUntil: later(5) },
      { due: true, error: 'There’s no sound in it.' },
    ]) {
      for (const copy of [undefined, cleaned]) {
        const line = say({ sound, cleaning, cleaned: copy })
        expect(line).toContain(ticked)
        expect(line).not.toMatch(/plays the (last copy|original until|original, and)/)
      }
    }
  })
})

describe('times', () => {
  it.each([
    ['1:05', 65],
    [' 75:00 ', 4500],
    ['1:02:05', 3725],
    ['0:00', 0],
  ])('reads %s', (text, seconds) => expect(parseClock(text)).toBe(seconds))

  it.each(['', '65', '1:5', '1:65', '1:60:00', 'one', '-1:00', '1:02:05:00'])(
    'doesn’t take %j for one',
    (text) => expect(parseClock(text)).toBeUndefined(),
  )

  it('says them aloud, and how long is left', () => {
    expect(spokenTime(3725)).toBe('1 hour 2 minutes 5 seconds')
    expect(spokenTime(60)).toBe('1 minute')
    expect(spokenTime(0)).toBe('0 seconds')
    expect(timeLeftLine(181)).toBe('About 4 minutes left')
    expect(timeLeftLine(5)).toBe('About 1 minute left')
  })
})

describe('how long is left', () => {
  afterEach(() => vi.useRealTimers())

  it('is judged by the pace since the work was first seen, once there’s enough to go by', () => {
    vi.useFakeTimers({ now: NOW })
    const first = { at: NOW - 60_000, progress: 10 }
    expect(secondsLeft(first, 12)).toBeUndefined()
    expect(secondsLeft(first, 40)).toBe(120)
  })
})

describe('the warnings about a trim', () => {
  it('warns when too little would be left, or less than half', () => {
    expect(keptWarning({ startAt: 100, endAt: 105 }, 2710)).toBe(
      'The end has to come after the start, so nothing is cut off. Change one of them.',
    )
    expect(keptWarning({ startAt: 2000, endAt: 100 }, 2710)).toContain('nothing is cut off')
    expect(keptWarning({ endAt: 725 }, 2710)).toBe('This keeps only 12:05 of 45:10. Is that right?')
    expect(keptWarning({ startAt: 65 }, 2710)).toBeUndefined()
    expect(keptWarning({}, 8)).toBeUndefined()
  })

  it('asks for a save only when there’d be something to make', () => {
    const trimmed = { ...cleaned, madeFrom: '1|a.mp3|5|65-' }
    const saved = { sound: {}, cleaned }
    const save = 'Save to make the copy again with these times. The website plays the last copy'
    expect(unsavedWarning({ startAt: 65 }, saved, 2710)).toBe(`${save} until it’s ready.`)
    expect(unsavedWarning({ startAt: 65 }, {}, 2710)).toBe(
      'Save to make the copy with these times. The website plays the original until it’s ready.',
    )
    expect(unsavedWarning({}, saved, 2710)).toBeUndefined()
    expect(unsavedWarning({ startAt: 65, useOriginal: true }, saved, 2710)).toBeUndefined()
    expect(unsavedWarning({ startAt: 65 }, { sound: {}, cleaned: trimmed }, 2710)).toBeUndefined()
  })
})
