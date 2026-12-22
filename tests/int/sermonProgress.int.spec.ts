import { describe, expect, it } from 'vitest'

import {
  MAX_REMEMBERED,
  RING_LENGTH,
  clock,
  forgetPlace,
  isFinished,
  playButtonName,
  progressDescription,
  readPlaces,
  recordingKey,
  rememberPlace,
  rememberedProgress,
  ringNeedsRedraw,
  ringStep,
  timeLeft,
  writePlaces,
  type Progress,
} from '@/components/Sermons/progress'

const ID = '4f1c2b3a-1111-4222-8333-944455556666'
const TITLE = 'Babylon and the People of God'

const at = (status: Progress['status'], position = 0, duration = 1500): Progress => ({
  status,
  position,
  duration,
})

describe('the ring around a sermon’s play button', () => {
  it('is drawn again only once its arc has grown about half a pixel', () => {
    // 20 minutes: under 0.2px a second, so about every 3.6 seconds
    const step = ringStep(20 * 60)
    expect((step / (20 * 60)) * RING_LENGTH).toBeCloseTo(0.5)
    expect(step).toBeGreaterThan(3)
    expect(ringNeedsRedraw(0, 3, 20 * 60)).toBe(false)
    expect(ringNeedsRedraw(0, 3.7, 20 * 60)).toBe(true)
    expect(ringNeedsRedraw(600, 603, 20 * 60)).toBe(false)
  })

  it('is never drawn more than once a second, however short the recording', () => {
    expect(ringStep(60)).toBe(1)
    expect(ringNeedsRedraw(0, 0.75, 60)).toBe(false)
    expect(ringNeedsRedraw(0, 1, 60)).toBe(true)
  })

  it('is drawn again at once after a seek back', () => {
    expect(ringNeedsRedraw(600, 300, 20 * 60)).toBe(true)
  })
})

describe('what a sermon card says about the time left', () => {
  it('says the exact time left while playing or paused partway', () => {
    expect(timeLeft(at('playing', 378, 1500))).toBe('18:42 left')
    expect(timeLeft(at('paused', 378, 1500))).toBe('18:42 left')
    expect(timeLeft(at('playing', 0, 3725))).toBe('1:02:05 left')
  })

  it('says the minutes left for a sermon started before (the card adds Resume)', () => {
    expect(timeLeft(at('started', 378, 1500))).toBe('18 min left')
    expect(timeLeft(at('started', 600, 4500))).toBe('1 hr 5 min left')
    // A whole hour has no "0 min"
    expect(timeLeft(at('started', 900, 4500))).toBe('1 hr left')
    // Never "0 min"
    expect(timeLeft(at('started', 1440, 1500))).toBe('1 min left')
  })

  it('says Played once finished, and nothing before it starts', () => {
    expect(timeLeft(at('played', 1500, 1500))).toBe('Played')
    expect(timeLeft(at('new'))).toBeUndefined()
    // Not knowing its length, it can't say
    expect(timeLeft(at('playing', 10, 0))).toBeUndefined()
  })

  it('counts the last half minute as finished', () => {
    expect(isFinished({ position: 1470, duration: 1500 })).toBe(true)
    expect(isFinished({ position: 1460, duration: 1500 })).toBe(false)
    // A tenth of a short recording
    expect(isFinished({ position: 50, duration: 60 })).toBe(false)
    expect(isFinished({ position: 55, duration: 60 })).toBe(true)
  })

  it('writes times as a clock', () => {
    expect(clock(0)).toBe('0:00')
    expect(clock(432.9)).toBe('7:12')
    expect(clock(3725)).toBe('1:02:05')
  })
})

describe('what screen readers hear of the play button', () => {
  it('names what it does, to which sermon, and from where', () => {
    expect(playButtonName(TITLE, at('new'))).toBe(`Play ${TITLE}`)
    expect(playButtonName(TITLE, at('playing', 432))).toBe(`Pause ${TITLE}`)
    expect(playButtonName(TITLE, at('paused', 432))).toBe(`Resume ${TITLE} at 7:12`)
    expect(playButtonName(TITLE, at('started', 432))).toBe(`Resume ${TITLE} at 7:12`)
    // Finished: playing it again starts at the beginning
    expect(playButtonName(TITLE, at('played', 1500))).toBe(`Play ${TITLE}`)
  })

  it('describes how much has been played, in whole minutes', () => {
    expect(progressDescription(at('new'))).toBeUndefined()
    expect(progressDescription(at('playing', 432, 1500))).toBe('7 of 25 minutes played')
    expect(progressDescription(at('started', 432, 1500))).toBe('7 of 25 minutes played')
    expect(progressDescription(at('paused', 20, 60))).toBe('0 of 1 minute played')
    expect(progressDescription(at('played', 1500, 1500))).toBe('Played')
  })
})

describe('remembering where each sermon was left', () => {
  it('goes by the recording’s public id', () => {
    expect(recordingKey(`/sermons/audio/${ID}.mp3`)).toBe(ID)
    expect(recordingKey(`/sermons/audio/${ID}.m4a?download`)).toBe(ID)
    expect(recordingKey('/sermons/audio/not a key.mp3')).toBeUndefined()
  })

  it('stores whole seconds, most recent first, and reads them back', () => {
    let places = rememberPlace(new Map(), 'a', { position: 432.7, duration: 1500.4 })
    places = rememberPlace(places, 'b', { position: 60, duration: 1800 })
    places = rememberPlace(places, 'a', { position: 500.2, duration: 1500.4 })
    const stored = writePlaces(places)
    expect(stored).toBe('{"v":1,"s":[["a",500,1500],["b",60,1800]]}')
    expect([...readPlaces(stored)]).toEqual([
      ['a', { position: 500, duration: 1500 }],
      ['b', { position: 60, duration: 1800 }],
    ])
  })

  it(`keeps only the ${MAX_REMEMBERED} heard most recently`, () => {
    let places = new Map<string, { position: number; duration: number }>()
    for (let i = 0; i < MAX_REMEMBERED + 20; i++) {
      places = rememberPlace(places, `s${i}`, { position: 60, duration: 1500 })
    }
    expect(places.size).toBe(MAX_REMEMBERED)
    expect(places.has(`s${MAX_REMEMBERED + 19}`)).toBe(true)
    expect(places.has('s19')).toBe(false)
    expect(places.has('s20')).toBe(true)
    // Small: well under 10 KB with the longest ids
    const long = new Map([...places].map(([, place], i) => [`${ID.slice(0, 32)}${i}`, place]))
    expect(writePlaces(long).length).toBeLessThan(10_000)
  })

  it('forgets one place, keeping the others in their order', () => {
    const places = new Map([
      ['a', { position: 500, duration: 1500 }],
      ['b', { position: 60, duration: 1800 }],
      ['c', { position: 90, duration: 1800 }],
    ])
    expect([...forgetPlace(places, 'b').keys()]).toEqual(['a', 'c'])
    // A new map: the one read isn't changed
    expect(places.size).toBe(3)
    expect(writePlaces(forgetPlace(new Map([['a', places.get('a')!]]), 'a'))).toBe('{"v":1,"s":[]}')
  })

  it('ignores anything it didn’t write', () => {
    for (const stored of [
      null,
      '',
      'not json',
      '[]',
      '"text"',
      '{"s":[["a",60,1500]]}',
      '{"v":2,"s":[["a",60,1500]]}',
      '{"v":1,"s":{"a":[60,1500]}}',
    ]) {
      expect(readPlaces(stored).size).toBe(0)
    }
    // Bad entries are skipped, good ones kept
    const places = readPlaces(
      JSON.stringify({
        v: 1,
        s: [
          ['ok', 60, 1500],
          ['negative', -5, 1500],
          ['past-the-end', 1600, 1500],
          ['no-length', 60, 0],
          ['text', '60', 1500],
          ['infinite', 60, null],
          ['short', 60],
          [42, 60, 1500],
          ['x'.repeat(65), 60, 1500],
          'not an entry',
          ['ok', 90, 1500],
        ],
      }),
    )
    expect([...places]).toEqual([['ok', { position: 60, duration: 1500 }]])
  })

  it('offers Resume after a real listen, and Played once finished', () => {
    expect(rememberedProgress(undefined)).toEqual(at('new', 0, 0))
    // A few seconds is likely a click by mistake
    expect(rememberedProgress({ position: 5, duration: 1500 }).status).toBe('new')
    expect(rememberedProgress({ position: 432, duration: 1500 })).toEqual(at('started', 432))
    expect(rememberedProgress({ position: 1480, duration: 1500 })).toEqual(at('played', 1500))
  })
})
