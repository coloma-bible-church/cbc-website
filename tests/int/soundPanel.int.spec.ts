// The Sound part of a recording's page: what it says, the track with its two calipers, the one play
// button, the switch, and what it asks for while a copy is made
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SermonAudio } from '@/collections/SermonAudio'
import { ASK_EVERY_MS, SoundPanel } from '@/sermons/sound/SoundPanel'

type Doc = Record<string, unknown>

// The admin around the panel: a recording's page, with the form's values as Payload keeps them
const editor = vi.hoisted(() => ({
  id: 7 as number | undefined,
  saved: undefined as Record<string, unknown> | undefined,
  values: {} as Record<string, unknown>,
}))
vi.mock('@payloadcms/ui', async () => {
  const { useState } = await import('react')
  return {
    useDocumentInfo: () => ({ id: editor.id, savedDocumentData: editor.saved }),
    useConfig: () => ({ config: { routes: { api: '/api' }, serverURL: 'https://example.test' } }),
    useField: ({ path }: { path: string }) => {
      const [, changed] = useState(0)
      return {
        value: editor.values[path],
        setValue: (value: unknown) => {
          editor.values[path] = value
          changed((n) => n + 1)
        },
      }
    },
  }
})

const sound = SermonAudio.fields.find((field) => 'name' in field && field.name === 'sound')
const field = sound as unknown as ComponentProps<typeof SoundPanel>['field']

const ORIGINAL = 'https://files.test/sermons/folder/sermon.mp3'
const COPY = 'https://files.test/sermons/cleaned/a.mp3'
const made = (trim = '-') => ({
  file: 'cleaned/a.mp3',
  url: COPY,
  madeFrom: `1|folder/sermon.mp3|100|${trim}`,
  loudnessBefore: -35.5,
  loudnessAfter: -19,
  noiseReduced: true,
})
const recording = (more: Doc = {}): Doc => ({
  id: 7,
  filename: 'sermon.mp3',
  url: ORIGINAL,
  duration: 2710,
  sound: {},
  cleaned: made(),
  cleaning: { due: false, waveform: [0, 50, 100, 20] },
  ...more,
})

function open(doc: Doc | null = recording(), props: { readOnly?: boolean } = {}) {
  editor.saved = doc ?? undefined
  const values = (doc?.sound ?? {}) as Doc
  editor.values = {
    'sound.startAt': values.startAt ?? null,
    'sound.endAt': values.endAt ?? null,
    'sound.useOriginal': values.useOriginal ?? false,
  }
  return render(createElement(SoundPanel, { field, path: 'sound', ...props }))
}

const player = () => document.querySelector('audio')!
const slider = (name: 'Start' | 'End') => screen.getByRole('slider', { name })
const position = () => screen.getByRole('slider', { name: 'Play position' })
const jumpKey = (key: string, shiftKey = false) => fireEvent.keyDown(position(), { key, shiftKey })
/** A pointer on the track, which is 271 pixels wide from 100 for 2710 seconds */
function onTrack(type: string, clientX: number) {
  document.querySelector('.sound-panel__scale')!.getBoundingClientRect = () =>
    ({ left: 100, width: 271 }) as DOMRect
  const wave = document.querySelector('.sound-panel__wave')!
  fireEvent(wave, new MouseEvent(type, { bubbles: true, clientX, button: 0 }))
}
const tap = (clientX: number) => {
  onTrack('pointerdown', clientX)
  onTrack('pointerup', clientX)
}
const button = (name: string) => screen.getByRole('button', { name })
const box = (name: 'Start at' | 'End at') => screen.getByLabelText(name) as HTMLInputElement
const press = (name: 'Start' | 'End', key: string, shiftKey = false) => {
  fireEvent.keyDown(slider(name), { key, shiftKey })
  fireEvent.keyUp(slider(name), { key, shiftKey })
}
/** As the browser does once it has read a new file's start */
const loaded = () => fireEvent.loadedMetadata(player())
const statuses = () => screen.getAllByRole('status').map((region) => region.textContent)

beforeEach(() => {
  editor.id = 7
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.unstubAllGlobals()
})

describe('the Sound panel', () => {
  it('is the sound group’s field', () => {
    expect(sound).toMatchObject({
      admin: { components: { Field: '@/sermons/sound/SoundPanel#SoundPanel' } },
    })
  })

  it('only says what will happen before the first save', () => {
    editor.id = undefined
    open(null)
    expect(screen.getByRole('heading', { name: 'Sound' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toBe(
      'After you save, the website makes a cleaned-up copy by itself: as loud as other podcasts, with less background noise. The original is always kept.',
    )
    expect(screen.queryByRole('slider')).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()
  })

  it('says what was done, and plays the copy on one track', () => {
    const { container } = open()
    expect(statuses()[0]).toBe(
      'Made louder, to match other podcasts. Quiet parts brought up. Background noise reduced.Loudness: -35.5 before, -19 now (LUFS).',
    )
    expect(container.querySelectorAll('audio')).toHaveLength(1)
    expect(player().getAttribute('src')).toBe(COPY)
    expect(screen.getByText('Playing the cleaned-up copy')).toBeTruthy()
    expect(screen.getByText('0:00 of 45:10')).toBeTruthy()
    expect(container.querySelector('svg path')!.getAttribute('d')).toMatch(/^M0\.0,/)
    expect(slider('End').getAttribute('aria-valuetext')).toBe('45 minutes 10 seconds')
    expect(box('Start at').value).toBe('')
    const help = document.getElementById(box('Start at').getAttribute('aria-describedby')!)
    expect(help!.textContent).toMatch(/^Optional\. Where the cleaned-up copy starts/)
    expect(progressBar()).toBeNull()
  })

  it('moves a caliper with the keys, and puts the player where it can be heard', () => {
    open()
    press('Start', 'ArrowRight', true)
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(11)
    expect(box('Start at').value).toBe('0:11')
    // The copy has no such cut yet, so the original plays
    expect(player().getAttribute('src')).toBe(ORIGINAL)
    expect(screen.getByText('Playing the original')).toBeTruthy()
    loaded()
    expect(player().currentTime).toBe(11)
    expect(screen.getByText(/^Save to make the copy again with these times/)).toBeTruthy()

    press('End', 'ArrowLeft', true)
    expect(editor.values['sound.endAt']).toBe(2700)
    expect(screen.getByText('44:55 of 45:10')).toBeTruthy()

    // Back to the start and end is empty again, and the copy it was made with
    press('Start', 'Home')
    press('End', 'End')
    expect(editor.values).toMatchObject({ 'sound.startAt': null, 'sound.endAt': null })
    expect(player().getAttribute('src')).toBe(COPY)
  })

  it('drags a caliper along the track', () => {
    const { container } = open()
    const scale = container.querySelector('.sound-panel__scale')!
    scale.getBoundingClientRect = () => ({ left: 100, width: 271 }) as DOMRect
    const pointer = (type: string, clientX: number) =>
      fireEvent(slider('Start'), new MouseEvent(type, { bubbles: true, clientX, button: 0 }))
    pointer('pointermove', 200)
    expect(editor.values['sound.startAt']).toBeNull()
    pointer('pointerdown', 100)
    pointer('pointermove', 106.5)
    pointer('pointerup', 106.5)
    expect(editor.values['sound.startAt']).toBe(65)
    loaded()
    expect(player().currentTime).toBe(65)
  })

  it('moves a second at a time with the buttons, and takes typed times', () => {
    open()
    fireEvent.click(button('+1 s (Start at)'))
    fireEvent.click(button('-1 s (End at)'))
    expect(editor.values).toMatchObject({ 'sound.startAt': 1, 'sound.endAt': 2709 })

    fireEvent.change(box('Start at'), { target: { value: '1:05' } })
    expect(editor.values['sound.startAt']).toBe(65)
    fireEvent.change(box('Start at'), { target: { value: '1:0' } })
    expect(screen.queryByText(/^Write the time like/)).toBeNull()
    fireEvent.blur(box('Start at'))
    expect(screen.getByText(/^Write the time like 1:05, or 1:02:05 past an hour/)).toBeTruthy()
    expect(editor.values['sound.startAt']).toBe(65)

    // Past the end keeps the end, once the box is left
    fireEvent.change(box('End at'), { target: { value: '48:20' } })
    expect(box('End at').value).toBe('48:20')
    fireEvent.blur(box('End at'))
    expect(editor.values['sound.endAt']).toBeNull()
    expect(box('End at').value).toBe('')

    fireEvent.change(box('Start at'), { target: { value: '' } })
    expect(editor.values['sound.startAt']).toBeNull()
  })

  it('warns about a trim that leaves little or nothing', () => {
    open()
    fireEvent.change(box('End at'), { target: { value: '12:05' } })
    expect(screen.getByText('This keeps only 12:05 of 45:10. Is that right?')).toBeTruthy()
    fireEvent.change(box('Start at'), { target: { value: '30:00' } })
    expect(screen.getByText(/^The end has to come after the start/)).toBeTruthy()
  })

  it('plays what a visitor will hear of the original: from the start to the end chosen', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    const play = vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    const pause = vi.spyOn(element, 'pause').mockImplementation(() => {
      fireEvent.pause(element)
    })
    Object.defineProperty(element, 'readyState', { value: 1 })
    fireEvent.click(button('Play'))
    expect(play).toHaveBeenCalled()
    expect(element.currentTime).toBe(65)
    element.currentTime = 1999
    fireEvent.timeUpdate(element)
    expect(pause).not.toHaveBeenCalled()
    element.currentTime = 2000.1
    fireEvent.timeUpdate(element)
    expect(pause).toHaveBeenCalled()
    expect(button('Play')).toBeTruthy()
  })

  it('plays the copy from the trim it was made with', () => {
    open(recording({ sound: { startAt: 65 }, cleaned: made('65-') }))
    expect(player().getAttribute('src')).toBe(COPY)
    loaded()
    expect(screen.getByText('1:05 of 45:10')).toBeTruthy()
    player().currentTime = 10
    fireEvent.timeUpdate(player())
    expect(screen.getByText('1:15 of 45:10')).toBeTruthy()
  })

  it('plays the original whole when it’s ticked, and holds the calipers still', () => {
    open(recording({ sound: { startAt: 65 }, cleaned: made('65-') }))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Use the original' }))
    expect(editor.values['sound.useOriginal']).toBe(true)
    expect(player().getAttribute('src')).toBe(ORIGINAL)
    expect(screen.getByText('The original plays whole, as uploaded.')).toBeTruthy()
    expect(
      screen.getByText('Use the original is ticked, so the website plays the whole recording.'),
    ).toBeTruthy()
    expect(slider('Start').getAttribute('aria-disabled')).toBe('true')
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(65)
    expect(box('Start at').disabled).toBe(true)
    expect((button('+1 s (Start at)') as HTMLButtonElement).disabled).toBe(true)
  })

  it('jumps and scrubs on the track, leaving the calipers where they are', () => {
    open()
    loaded()
    Object.defineProperty(player(), 'readyState', { value: 1 })
    tap(150)
    expect(player().currentTime).toBe(500)
    expect(position().getAttribute('aria-valuetext')).toBe('8 minutes 20 seconds')
    expect(document.activeElement).toBe(position())
    onTrack('pointerdown', 150)
    onTrack('pointermove', 200)
    expect(player().currentTime).toBe(1000)
    onTrack('pointerup', 250)
    expect(player().currentTime).toBeCloseTo(1500)
    // Moving over it without holding does nothing, nor does a drag the page takes to scroll
    onTrack('pointermove', 300)
    onTrack('pointerdown', 300)
    onTrack('pointercancel', 300)
    expect(player().currentTime).toBeCloseTo(1500)
    expect(editor.values).toMatchObject({ 'sound.startAt': null, 'sound.endAt': null })
  })

  it('moves the play position with the keys', () => {
    open()
    expect(screen.getAllByRole('slider')[0]).toBe(position())
    jumpKey('ArrowRight')
    jumpKey('ArrowUp', true)
    expect(position().getAttribute('aria-valuenow')).toBe('35')
    jumpKey('ArrowLeft')
    expect(screen.getByText('0:30 of 45:10')).toBeTruthy()
    jumpKey('End')
    expect(position().getAttribute('aria-valuetext')).toBe('45 minutes 10 seconds')
    jumpKey('Home')
    expect(position().getAttribute('aria-valuetext')).toBe('0 seconds')
  })

  it('goes to the nearest place the copy has, from outside its calipers', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: made('65-2000') }))
    loaded()
    Object.defineProperty(player(), 'readyState', { value: 1 })
    expect(position().getAttribute('aria-valuemin')).toBe('65')
    expect(position().getAttribute('aria-valuemax')).toBe('2000')
    tap(371)
    expect(player().currentTime).toBe(1935)
    expect(screen.getByText('33:20 of 45:10')).toBeTruthy()
    tap(100)
    expect(player().currentTime).toBe(0)
    expect(screen.getByText('1:05 of 45:10')).toBeTruthy()
  })

  it('plays on from a place chosen outside what a visitor gets of the original', () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    Object.defineProperty(element, 'readyState', { value: 1 })
    vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    const pause = vi.spyOn(element, 'pause').mockImplementation(() => {})
    tap(350)
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(2500)
    element.currentTime = 2501
    fireEvent.timeUpdate(element)
    // Nor does a jump past the End while playing stop it
    jumpKey('Home')
    jumpKey('End')
    element.currentTime = 2710
    fireEvent.timeUpdate(element)
    expect(pause).not.toHaveBeenCalled()
  })

  it.each([
    ['before the Start', 110, 100],
    ['after the End', 350, 2500],
  ])('keeps a place chosen %s through a pause', (_, x, chosen) => {
    open(recording({ sound: { startAt: 600, endAt: 2000 }, cleaned: null }))
    loaded()
    const element = player()
    Object.defineProperty(element, 'readyState', { value: 1 })
    vi.spyOn(element, 'play').mockImplementation(async () => {
      fireEvent.play(element)
    })
    vi.spyOn(element, 'pause').mockImplementation(() => {
      fireEvent.pause(element)
    })
    tap(x)
    fireEvent.click(button('Play'))
    element.currentTime = chosen + 2
    fireEvent.timeUpdate(element)
    fireEvent.click(button('Pause'))
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(chosen + 2)

    // Once it has played out, Play starts over from the Start
    element.currentTime = 2710
    fireEvent.timeUpdate(element)
    fireEvent.ended(element)
    fireEvent.pause(element)
    fireEvent.click(button('Play'))
    expect(element.currentTime).toBe(600)
  })

  it('is read-only for a reviewer, who can still listen and jump', () => {
    open(recording(), { readOnly: true })
    expect(box('Start at').disabled).toBe(true)
    expect((screen.getByRole('checkbox') as HTMLInputElement).disabled).toBe(true)
    expect(slider('End').getAttribute('aria-disabled')).toBe('true')
    expect(screen.getAllByRole('button').map((each) => each.textContent)).toEqual(['Play'])
    tap(150)
    expect(screen.getByText('8:20 of 45:10')).toBeTruthy()
  })
})

const progressBar = () => screen.queryByRole('progressbar', { name: 'Cleaning up' })

describe('while a copy is made', () => {
  const soon = () => new Date(Date.now() + 300_000).toISOString()
  let now: Doc
  let others: number
  const asked = vi.fn(async (url: string) => ({
    ok: true,
    json: async () => (url.includes('where') ? { totalDocs: others } : now),
  }))
  const wait = (ms = ASK_EVERY_MS) => act(() => vi.advanceTimersByTimeAsync(ms))

  beforeEach(() => {
    vi.useFakeTimers()
    vi.stubGlobal('fetch', asked)
    asked.mockClear()
    others = 0
  })

  it('shows progress and the time left, and changes by itself when it’s done', async () => {
    const running = (progress: number) =>
      recording({ cleaned: null, cleaning: { due: true, runningUntil: soon(), progress } })
    now = recording({ cleaned: null, cleaning: { due: true } })
    open(now)
    expect(progressBar()!.getAttribute('value')).toBe('0')
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)

    others = 1
    await wait()
    expect(asked.mock.calls[0][0]).toBe('https://example.test/api/sermon-audio/7?depth=0')
    expect(statuses()[0]).toMatch(/^Waiting for another recording to finish\./)

    now = running(10)
    await wait()
    expect(progressBar()!.getAttribute('value')).toBe('10')
    expect(screen.queryByText(/left$/)).toBeNull()
    now = running(20)
    await wait(ASK_EVERY_MS)
    // 10 in 5 seconds, and 80 to go
    expect(screen.getByText('20% · About 1 minute left')).toBeTruthy()

    now = recording()
    await wait()
    expect(progressBar()).toBeNull()
    expect(statuses()[0]).toMatch(/^Made louder/)
    expect(player().getAttribute('src')).toBe(COPY)

    // A trim chosen now is compared with the copy that has just arrived, not the page's older one
    fireEvent.change(box('Start at'), { target: { value: '1:05' } })
    expect(screen.getByText(/The website plays the last copy until it’s ready\.$/)).toBeTruthy()

    const calls = asked.mock.calls.length
    await wait(ASK_EVERY_MS * 3)
    expect(asked).toHaveBeenCalledTimes(calls)
  })

  it('keeps asking after a failure, which it tries again', async () => {
    now = recording({ cleaning: { due: true, error: 'There’s no sound in it.' } })
    open(now)
    expect(progressBar()).toBeNull()
    await wait()
    expect(asked).toHaveBeenCalled()
  })

  it('asks nothing about a recording with nothing to wait for', async () => {
    open()
    await wait(ASK_EVERY_MS * 3)
    expect(asked).not.toHaveBeenCalled()
  })
})
