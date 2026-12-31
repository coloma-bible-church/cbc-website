// The Sound part of a recording's page: what it says, the track with its two calipers, the one play
// button, the switch, what it asks for while a copy is made, and its part in making one in this
// browser (soundBrowserWork has the rest of that)
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement, type ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SermonAudio } from '@/collections/SermonAudio'
import type { Work } from '@/sermons/sound/browser/work'
import { ASK_EVERY_MS, SoundPanel } from '@/sermons/sound/SoundPanel'

type Doc = Record<string, unknown>

// The admin around the panel: a recording's page, with the form's values as Payload keeps them
const editor = vi.hoisted(() => ({
  id: 7 as number | string | undefined,
  /** The recording as the page was last given it, and as it was last saved */
  initial: undefined as Record<string, unknown> | undefined,
  saved: undefined as Record<string, unknown> | undefined,
  values: {} as Record<string, unknown>,
  /** The form's file, and what's done to the form */
  file: undefined as File | undefined,
  dispatch: (_action: object) => {},
}))
vi.mock('@payloadcms/ui', async () => {
  const { useState } = await import('react')
  const form = {
    dispatchFields: (action: object) => editor.dispatch(action),
    getField: (path: string) => (path === 'file' ? { value: editor.file } : undefined),
  }
  return {
    useForm: () => form,
    useFormFields: (select: (context: [object]) => unknown) =>
      select([{ file: editor.file && { value: editor.file } }]),
    useDocumentInfo: () => ({
      id: editor.id,
      initialData: editor.initial,
      savedDocumentData: editor.saved,
    }),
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

// The cleaning up in this browser
const here = vi.hoisted(() => ({
  work: undefined as Record<string, unknown> | undefined,
  changed: () => {},
  offer: vi.fn(),
  opened: vi.fn(),
  closed: vi.fn(),
  saved: vi.fn(),
}))
vi.mock('@/sermons/sound/browser/work', async (importOriginal) => ({
  sameFile: (await importOriginal<typeof import('@/sermons/sound/browser/work')>()).sameFile,
  getWork: () => here.work,
  subscribe: (listener: () => void) => {
    here.changed = listener
    return () => {}
  },
  offer: here.offer,
  opened: (id: number) => {
    here.opened(id)
    return () => here.closed(id)
  },
  saved: here.saved,
}))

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
  editor.initial = editor.saved = doc ?? undefined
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
/** Drags a caliper through places on the track, given as onTrack's, and lets go unless told not to */
function drag(name: 'Start' | 'End', through: number[], letGo = true) {
  document.querySelector('.sound-panel__scale')!.getBoundingClientRect = () =>
    ({ left: 100, width: 271 }) as DOMRect
  const pointer = (type: string, clientX: number) =>
    fireEvent(slider(name), new MouseEvent(type, { bubbles: true, clientX, button: 0 }))
  pointer('pointerdown', through[0])
  for (const x of through) pointer('pointermove', x)
  if (letGo) pointer('pointerup', through.at(-1)!)
}

/**
 * The browser's side of the <audio>, which jsdom leaves out. As browsers do, another file starts
 * out paused and at 0, and whatever was still to be said of the last one never is.
 */
const browser = {
  paused: true,
  ready: false,
  refuses: false,
  ended: false,
  error: null as { code: number } | null,
  /** What it's about to say */
  events: [] as string[],
  /** Ends each play() that hasn't started */
  waiting: [] as ((error: DOMException) => void)[],
}
const abort = () =>
  browser.waiting.splice(0).forEach((end) => end(new DOMException('', 'AbortError')))
function load(element: HTMLMediaElement) {
  abort()
  Object.assign(browser, { paused: true, ready: false, ended: false, error: null })
  browser.events = ['emptied', 'timeupdate']
  element.currentTime = 0
}
/** Lets the browser say what it was about to, and what play() came to */
const said = () =>
  act(async () => {
    for (let event; (event = browser.events.shift());) fireEvent(player(), new Event(event))
  })
/** As the browser does once it has read a file's start */
async function loaded() {
  await said()
  browser.ready = true
  fireEvent.loadedMetadata(player())
}
/** Plays up to a place in the file */
function playTo(seconds: number) {
  expect(player().paused).toBe(false)
  player().currentTime = seconds
  fireEvent.timeUpdate(player())
}
/** Gets to the end of the file */
function playOut() {
  Object.assign(browser, { paused: true, ended: true })
  browser.events.push('pause', 'ended')
}
/** What plays, where in the file it is, and that the button and the words agree */
async function expectPlaying(src: string, at: number) {
  await said()
  expect(player().getAttribute('src')).toBe(src)
  expect(player().paused).toBe(false)
  expect(button('Pause')).toBeTruthy()
  expect(player().currentTime).toBe(at)
  expect(
    screen.getByText(src === COPY ? 'Playing the cleaned-up copy' : 'Playing the original'),
  ).toBeTruthy()
}
async function expectPaused() {
  await said()
  expect(player().paused).toBe(true)
  expect(button('Play')).toBeTruthy()
}
const statuses = () => screen.getAllByRole('status').map((region) => region.textContent)

beforeEach(() => {
  editor.id = 7
  editor.file = undefined
  editor.dispatch = () => {}
  here.work = undefined
  for (const told of [here.offer, here.opened, here.closed, here.saved]) told.mockClear()
  Object.assign(browser, { paused: true, ready: false, ended: false, error: null })
  Object.assign(browser, { refuses: false, events: [], waiting: [] })
  const media = HTMLMediaElement.prototype
  vi.spyOn(media, 'paused', 'get').mockImplementation(() => browser.paused)
  vi.spyOn(media, 'ended', 'get').mockImplementation(() => browser.ended)
  vi.spyOn(media, 'readyState', 'get').mockImplementation(() => (browser.ready ? 1 : 0))
  Object.defineProperty(media, 'error', { configurable: true, get: () => browser.error })
  vi.spyOn(media, 'load').mockImplementation(function (this: HTMLMediaElement) {
    load(this)
  })
  vi.spyOn(media, 'play').mockImplementation(async () => {
    if (browser.refuses) throw new DOMException('', 'NotAllowedError')
    if (browser.paused) browser.events.push('play')
    browser.paused = false
    if (!browser.ready) await new Promise((_, end) => browser.waiting.push(end))
  })
  vi.spyOn(media, 'pause').mockImplementation(() => {
    if (!browser.paused) browser.events.push('pause')
    browser.paused = true
    abort()
  })
  // jsdom captures only a pointer that's really down, and the ones here are made up
  vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => {})
  const setAttribute = Element.prototype.setAttribute
  vi.spyOn(Element.prototype, 'setAttribute').mockImplementation(function (
    this: Element,
    name,
    value,
  ) {
    setAttribute.call(this, name, value)
    if (this instanceof HTMLMediaElement && name === 'src') load(this)
  })
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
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

  it('moves a caliper with the keys, and puts the player where it can be heard', async () => {
    open()
    press('Start', 'ArrowRight', true)
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(11)
    expect(box('Start at').value).toBe('0:11')
    // The copy has all of what's kept, so it goes on being the one that plays
    expect(player().getAttribute('src')).toBe(COPY)
    await loaded()
    expect(player().currentTime).toBe(11)
    expect(screen.getByText(/^Save to make the copy again with these times/)).toBeTruthy()

    press('End', 'ArrowLeft', true)
    expect(editor.values['sound.endAt']).toBe(2700)
    expect(screen.getByText('44:55 of 45:10')).toBeTruthy()

    // Back to the start and end is empty again
    press('Start', 'Home')
    press('End', 'End')
    expect(editor.values).toMatchObject({ 'sound.startAt': null, 'sound.endAt': null })
  })

  it('drags a caliper along the track', async () => {
    open()
    fireEvent(slider('Start'), new MouseEvent('pointermove', { bubbles: true, clientX: 200 }))
    expect(editor.values['sound.startAt']).toBeNull()
    drag('Start', [100, 106.5])
    expect(editor.values['sound.startAt']).toBe(65)
    await loaded()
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

  it.each([
    ['the original', ORIGINAL, null],
    ['the cleaned-up copy', COPY, made()],
  ])('plays what a visitor will hear of %s: from the Start to the End', async (_, src, cleaned) => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned }))
    await loaded()
    fireEvent.click(button('Play'))
    await expectPlaying(src, 65)
    playTo(1999)
    await expectPlaying(src, 1999)
    playTo(2000.1)
    await expectPaused()
    // Played out, so it starts over
    fireEvent.click(button('Play'))
    await expectPlaying(src, 65)
  })

  it('plays the copy from the trim it was made with', async () => {
    open(recording({ sound: { startAt: 65 }, cleaned: made('65-') }))
    expect(player().getAttribute('src')).toBe(COPY)
    await loaded()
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
    expect(
      screen.getByText('Use the original is ticked, so the website plays the whole recording.'),
    ).toBeTruthy()
    expect(slider('Start').getAttribute('aria-disabled')).toBe('true')
    press('Start', 'ArrowRight')
    expect(editor.values['sound.startAt']).toBe(65)
    expect(box('Start at').disabled).toBe(true)
    expect((button('+1 s (Start at)') as HTMLButtonElement).disabled).toBe(true)
  })

  it.each([
    ['without a trim', {}],
    ['with a trim that isn’t saved', { 'sound.startAt': 65 }],
  ])('puts nothing in or out above the box as it’s ticked, %s', (_, trim) => {
    const { container, rerender } = open()
    Object.assign(editor.values, trim)
    rerender(createElement(SoundPanel, { field, path: 'sound' }))
    // Or the box would move from under the pointer, and a second click would miss it
    const above = () =>
      [...container.querySelectorAll('p')]
        .filter((line) => line.compareDocumentPosition(checkbox) & line.DOCUMENT_POSITION_FOLLOWING)
        .map((line) => line.textContent)
    const checkbox = screen.getByRole('checkbox')
    const before = above()
    expect(before.length).toBeGreaterThan(2)
    fireEvent.click(checkbox)
    expect(above()).toEqual(before)
  })

  it('jumps and scrubs on the track, leaving the calipers where they are', async () => {
    open()
    await loaded()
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

  it('goes to the nearest place the copy has, from outside its calipers', async () => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned: made('65-2000') }))
    await loaded()
    expect(position().getAttribute('aria-valuemin')).toBe('65')
    expect(position().getAttribute('aria-valuemax')).toBe('2000')
    tap(371)
    expect(player().currentTime).toBe(1935)
    expect(screen.getByText('33:20 of 45:10')).toBeTruthy()
    tap(100)
    expect(player().currentTime).toBe(0)
    expect(screen.getByText('1:05 of 45:10')).toBeTruthy()
  })

  it.each([
    ['the original', ORIGINAL, null],
    ['the cleaned-up copy', COPY, made()],
  ])('plays on from a place chosen outside what a visitor gets of %s', async (_, src, cleaned) => {
    open(recording({ sound: { startAt: 65, endAt: 2000 }, cleaned }))
    await loaded()
    tap(350)
    fireEvent.click(button('Play'))
    await expectPlaying(src, 2500)
    playTo(2501)
    // Nor does a jump past the End while playing stop it
    jumpKey('Home')
    jumpKey('End')
    playTo(2709)
    await expectPlaying(src, 2709)
  })

  it.each([
    ['before the Start', 110, 100],
    ['after the End', 350, 2500],
  ])('keeps a place chosen %s through a pause', async (_, x, chosen) => {
    open(recording({ sound: { startAt: 600, endAt: 2000 }, cleaned: null }))
    await loaded()
    tap(x)
    fireEvent.click(button('Play'))
    playTo(chosen + 2)
    fireEvent.click(button('Pause'))
    await expectPaused()
    fireEvent.click(button('Play'))
    await expectPlaying(ORIGINAL, chosen + 2)

    // Once the file has played out, Play starts over from the Start
    playTo(2710)
    playOut()
    await expectPaused()
    fireEvent.click(button('Play'))
    await expectPlaying(ORIGINAL, 600)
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

describe('the player, while calipers and files change', () => {
  /** Opens a recording and plays it up to a place in its file */
  async function listen(doc: Doc, at: number) {
    open(doc)
    await loaded()
    fireEvent.click(button('Play'))
    await said()
    playTo(at)
  }

  it('plays on, still the cleaned-up copy, when the Start is dragged past the player', async () => {
    await listen(recording(), 300)
    drag('Start', [100, 120, 150], false)
    await expectPlaying(COPY, 300)
    playTo(301)
    // Let go of, it plays from the new Start
    drag('Start', [150])
    await expectPlaying(COPY, 500)
  })

  it('never says Pause with nothing playing, after a caliper has left the copy and come back', async () => {
    await listen(
      recording({ sound: { startAt: 600, endAt: 2000 }, cleaned: made('600-2000') }),
      100,
    )
    drag('Start', [160, 130])
    await loaded()
    await expectPlaying(ORIGINAL, 300)
    drag('Start', [130, 170])
    await loaded()
    // 700 in the recording is 100 into the copy
    await expectPlaying(COPY, 100)
    fireEvent.click(button('Pause'))
    await expectPaused()
  })

  it('starts over from the Start, not the file’s own, once the file has played out', async () => {
    await listen(recording({ sound: { startAt: 65 } }), 2709.9)
    playOut()
    await expectPaused()
    fireEvent.click(button('Play'))
    await expectPlaying(COPY, 65)
  })

  it('plays the 5 seconds before an End dragged to before the player, and stops there', async () => {
    await listen(recording(), 1500)
    drag('End', [371, 240, 200])
    await expectPlaying(COPY, 995)
    playTo(999.9)
    await expectPlaying(COPY, 999.9)
    playTo(1000.1)
    await expectPaused()
  })

  it('leaves the player alone until a caliper is let go of', async () => {
    await listen(
      recording({ sound: { startAt: 600, endAt: 2000 }, cleaned: made('600-2000') }),
      899.5,
    )
    // Out of the copy at the right, then right where the player is about to get to
    drag('End', [300, 320, 250.01], false)
    expect(editor.values['sound.endAt']).toBe(1500)
    playTo(900.5)
    await expectPlaying(COPY, 900.5)
    fireEvent.blur(slider('End'))
    await expectPlaying(COPY, 895)
  })

  it('compares the two from the same place, as the box is ticked and unticked', async () => {
    await listen(recording({ sound: { startAt: 65 }, cleaned: made('65-') }), 100)
    const element = player()
    fireEvent.click(screen.getByRole('checkbox'))
    await said()
    expect(screen.getByText('2:45 of 45:10')).toBeTruthy()
    await loaded()
    await expectPlaying(ORIGINAL, 165)
    playTo(170)
    fireEvent.click(screen.getByRole('checkbox'))
    await loaded()
    await expectPlaying(COPY, 105)
    // Some browsers let only the element someone started go on by itself
    expect(player()).toBe(element)
  })

  it('keeps up with quick presses, though the browser says what it did only afterwards', async () => {
    await listen(recording(), 100)
    fireEvent.click(button('Pause'))
    fireEvent.click(button('Play'))
    // Of the first press
    fireEvent(player(), new Event(browser.events.shift()!))
    expect(button('Pause')).toBeTruthy()
    await expectPlaying(COPY, 100)
    fireEvent.click(button('Pause'))
    await expectPaused()
  })

  it('stays paused in another file', async () => {
    await listen(recording(), 100)
    fireEvent.click(button('Pause'))
    fireEvent.click(screen.getByRole('checkbox'))
    await loaded()
    await expectPaused()
    expect(player().currentTime).toBe(100)
  })

  it('pauses while another file is still loading', async () => {
    await listen(recording(), 100)
    fireEvent.click(screen.getByRole('checkbox'))
    await said()
    fireEvent.click(button('Pause'))
    await expectPaused()
    await loaded()
    await expectPaused()
    // Nor does it start when the file has only just been changed
    fireEvent.click(button('Play'))
    await said()
    fireEvent.click(screen.getByRole('checkbox'))
    fireEvent.click(button('Pause'))
    await loaded()
    await expectPaused()
  })

  it('says Play when the browser refuses, and plays when it no longer does', async () => {
    open()
    await loaded()
    browser.refuses = true
    fireEvent.click(button('Play'))
    await expectPaused()
    browser.refuses = false
    fireEvent.click(button('Play'))
    await expectPlaying(COPY, 0)
    browser.refuses = true
    fireEvent.click(screen.getByRole('checkbox'))
    await expectPaused()
  })

  it('says Play after an error, and then loads the file again to go on', async () => {
    await listen(recording(), 100)
    browser.error = { code: 2 }
    fireEvent.error(player())
    await expectPaused()
    fireEvent.click(button('Play'))
    expect(browser.error).toBeNull()
    await loaded()
    await expectPlaying(COPY, 100)
  })
})

const progressBar = () => screen.queryByRole('progressbar', { name: 'Cleaning up' })

const soon = (seconds = 300) => new Date(Date.now() + seconds * 1000).toISOString()
/** What the website answers, `ahead` or behind of this device's clock by that many seconds */
const website = { now: {} as Doc, others: 0, ahead: 0 }
const asked = vi.fn(async (url: string) =>
  Response.json(url.includes('where') ? { totalDocs: website.others } : website.now, {
    headers: { Date: new Date(Date.now() + website.ahead * 1000).toUTCString() },
  }),
)
const wait = (ms = ASK_EVERY_MS) => act(() => vi.advanceTimersByTimeAsync(ms))
const askAsNeeded = () => {
  vi.useFakeTimers()
  vi.stubGlobal('fetch', asked)
  asked.mockClear()
  Object.assign(website, { others: 0, ahead: 0 })
}

describe('while a copy is made', () => {
  beforeEach(askAsNeeded)

  it('shows progress and the time left, and changes by itself when it’s done', async () => {
    const running = (progress: number) =>
      recording({ cleaned: null, cleaning: { due: true, runningUntil: soon(), progress } })
    website.now = recording({ cleaned: null, cleaning: { due: true } })
    open(website.now)
    expect(progressBar()!.getAttribute('value')).toBe('0')
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)

    website.others = 1
    await wait()
    expect(asked.mock.calls[0][0]).toBe('https://example.test/api/sermon-audio/7?depth=0')
    expect(statuses()[0]).toMatch(/^Waiting for another recording to finish\./)
    // Not one in someone's browser, which holds nothing up
    const others = new URL(asked.mock.calls[1][0]).searchParams
    expect(others.get('where[and][2][cleaning.nextTryAt][exists]')).toBe('true')

    website.now = running(10)
    await wait()
    expect(progressBar()!.getAttribute('value')).toBe('10')
    expect(screen.queryByText(/left$/)).toBeNull()
    website.now = running(20)
    await wait(ASK_EVERY_MS)
    // 10 in 5 seconds, and 80 to go
    expect(screen.getByText('20% · About 1 minute left')).toBeTruthy()

    website.now = recording()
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

  it('judges the time left afresh once the website takes over from a browser', async () => {
    const running = (progress: number) =>
      recording({ cleaned: null, cleaning: { due: true, runningUntil: soon(), progress } })
    website.now = running(0)
    open(website.now)
    await wait()
    website.now = running(40)
    await wait(60_000)
    website.now = running(10)
    await wait()
    expect(screen.queryByText(/left$/)).toBeNull()
    website.now = running(20)
    await wait()
    expect(screen.getByText('20% · About 1 minute left')).toBeTruthy()
  })

  it('plays on in a copy that arrives while someone listens, from the same place', async () => {
    const sound = { startAt: 65 }
    open(recording({ sound, cleaned: null, cleaning: { due: true } }))
    await loaded()
    fireEvent.click(button('Play'))
    playTo(300)
    await expectPlaying(ORIGINAL, 300)
    website.now = recording({ sound, cleaned: made('65-') })
    await wait()
    await loaded()
    await expectPlaying(COPY, 235)
  })

  it('keeps asking after a failure, which it tries again', async () => {
    website.now = recording({ cleaning: { due: true, error: 'There’s no sound in it.' } })
    open(website.now)
    expect(progressBar()).toBeNull()
    await wait()
    expect(asked).toHaveBeenCalled()
  })

  it('asks nothing about a recording with nothing to wait for', async () => {
    open()
    await wait(ASK_EVERY_MS * 3)
    expect(asked).not.toHaveBeenCalled()
  })

  it('goes by the website’s clock, not this device’s', async () => {
    // Two minutes behind this one, so a claim of a minute would look long over
    website.ahead = -120
    website.now = recording({
      cleaned: null,
      cleaning: { due: true, runningUntil: soon(-120 + 60), progress: 30 },
    })
    open(website.now)
    await wait()
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('30')

    website.now = recording({ cleaned: null, cleaning: { due: true } })
    await wait()
    const query = new URL(asked.mock.lastCall![0]).searchParams
    const since = Date.parse(query.get('where[and][1][cleaning.runningUntil][greater_than]')!)
    expect(Math.abs(since - (Date.now() - 120_000))).toBeLessThan(1_000)
  })
})

describe('cleaning up in this browser', () => {
  beforeEach(askAsNeeded)

  const STARTED =
    'This device has started on the cleaned-up copy: as loud as other podcasts, with less background noise. The original is always kept. Save whenever you’re ready. You don’t need to wait for this.'
  const fileOf = (name: string, size = 10) =>
    new File([new Uint8Array(size)], name, { type: 'audio/mpeg', lastModified: 1 })
  const waiting = (more: Doc = {}) =>
    recording({ cleaned: null, cleaning: { due: true, tries: 0, nextTryAt: soon(15) }, ...more })
  const now = (work: Partial<Work> | undefined) =>
    act(() => {
      here.work = work && { progress: 0, made: false, ...work }
      here.changed()
    })
  const draw = () => createElement(SoundPanel, { field, path: 'sound' })

  it('is handed the file chosen, and told when the form no longer has it', () => {
    editor.id = undefined
    const { rerender, unmount } = open(null)
    expect(here.offer).not.toHaveBeenCalled()
    editor.file = fileOf('a.mp3')
    rerender(draw())
    rerender(draw())
    expect(here.offer.mock.calls).toEqual([[editor.file]])
    unmount()
    expect(here.offer.mock.lastCall).toEqual([undefined])
  })

  it('shows how far it is with a file that’s chosen, and says when it’s ready', () => {
    editor.id = undefined
    const file = fileOf('a.mp3')
    editor.file = file
    const { rerender } = open(null)
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
    expect(progressBar()).toBeNull()
    now({ file, progress: 20, secondsLeft: 100 })
    expect(statuses()[0]).toBe(STARTED)
    expect(progressBar()!.getAttribute('value')).toBe('20')
    expect(screen.getByText('20% · About 2 minutes left')).toBeTruthy()

    editor.file = fileOf('renamed.mp3')
    rerender(draw())
    expect(statuses()[0]).toBe(STARTED)
    now({ file, progress: 90, made: true })
    expect(statuses()[0]).toBe(
      'The cleaned-up copy is ready. Save, and the website will use it. The original is always kept.',
    )
    expect(progressBar()).toBeNull()

    // It couldn't after all, or it's about another file
    now(undefined)
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
    now({ file: fileOf('b.mp3', 11) })
    expect(statuses()[0]).toMatch(/^After you save, the website makes/)
  })

  it('says so in place of the old file’s line when a file is being replaced', () => {
    editor.file = fileOf('b.mp3')
    open()
    expect(statuses()[0]).toMatch(/^Made louder/)
    now({ file: editor.file })
    expect(statuses()[0]).toBe(STARTED)
    expect(progressBar()).toBeTruthy()
  })

  it('says it’s being done here while this browser holds the recording, then asks at once', async () => {
    website.now = waiting()
    open(website.now)
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up\. It usually starts right away/)
    const file = fileOf('a.mp3')
    now({ file, id: 7, progress: 60, secondsLeft: 50 })
    const line =
      'Being cleaned up on this device. It usually takes a few minutes. You can close this page: the website will finish it. The website plays the original until it’s done.'
    expect(statuses()[0]).toBe(line)
    expect(screen.getByText('60% · About 1 minute left')).toBeTruthy()
    // What the website last heard is older than what this page knows
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(60), progress: 40 } })
    await wait()
    expect(statuses()[0]).toBe(line)
    expect(progressBar()!.getAttribute('value')).toBe('60')
    now({ file, id: 7, progress: 95, made: true })
    expect(progressBar()!.getAttribute('value')).toBe('95')

    website.now = recording()
    now(undefined)
    // Nothing older flashes by meanwhile
    expect(statuses()[0]).toBe(line)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Made louder/)
    expect(progressBar()).toBeNull()
  })

  it('says the same while this browser downloads the file of an older recording', () => {
    open(waiting({ cleaned: made() }))
    now({ id: 7, progress: 10 })
    expect(statuses()[0]).toBe(
      'Being cleaned up on this device. It usually takes a few minutes. You can close this page: the website will finish it. The website plays the last copy until it’s done.',
    )
    expect(progressBar()!.getAttribute('value')).toBe('10')
    expect(screen.queryByText(/ left$/)).toBeNull()
  })

  it('says so in a sermon’s drawer too, which has the recording’s id as text', () => {
    editor.id = '7'
    open(waiting())
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    expect(statuses()[0]).toMatch(/^Being cleaned up on this device/)
  })

  it('goes back to what the website says when it lets go before that was ever asked', async () => {
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(), progress: 5 } })
    const { rerender } = open(waiting())
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    now(undefined)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('5')

    // Nor does the next save bring back what was last done here
    now({ file: fileOf('a.mp3'), id: 7, progress: 60 })
    editor.saved = waiting({ sound: { startAt: 5 } })
    rerender(draw())
    now(undefined)
    editor.saved = waiting({ sound: { startAt: 6 } })
    rerender(draw())
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)
  })

  it('stops saying it’s done here once it lets go, though the website can’t be asked', async () => {
    website.now = waiting({ cleaning: { due: true, runningUntil: soon(60), progress: 20 } })
    open(website.now)
    now({ file: fileOf('a.mp3'), id: 7, progress: 60, secondsLeft: 50 })
    await wait()
    expect(statuses()[0]).toMatch(/^Being cleaned up on this device\./)

    // Signed out, say, or deleted
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 403 }))
    now(undefined)
    await wait(0)
    expect(statuses()[0]).toMatch(/^Being cleaned up now\./)
    expect(progressBar()!.getAttribute('value')).toBe('20')
  })

  it('says nothing about this browser on another recording’s page', () => {
    open(waiting())
    now({ file: fileOf('a.mp3'), id: 8, progress: 60 })
    expect(statuses()[0]).toMatch(/^Waiting to be cleaned up/)
    expect(progressBar()!.getAttribute('value')).toBe('0')
  })

  it('starts nothing for a recording that’s opened, or come back to, until a save', async () => {
    website.now = waiting()
    const { rerender } = open(recording())
    await wait()
    // Payload shows the page as it last was, then reads the recording again
    editor.initial = editor.saved = website.now
    rerender(draw())
    await wait()
    expect(here.offer).not.toHaveBeenCalled()
    expect(here.saved).not.toHaveBeenCalled()
    editor.saved = waiting({ sound: { startAt: 5 } })
    rerender(draw())
    expect(here.saved.mock.calls).toEqual([[editor.saved]])
  })

  it('is told of each save, and only then takes a replaced file out of the form', () => {
    const dispatch = vi.fn()
    editor.dispatch = dispatch
    const first = recording({ filesize: 100 })
    const { rerender } = open(first)
    const save = (doc: Doc) => {
      editor.saved = doc
      rerender(draw())
    }
    editor.file = fileOf('b.mp3', 200)
    rerender(draw())
    // Chosen while another save was on its way, so it hasn't been sent
    const trimmed = { ...first, sound: { startAt: 5 } }
    save(trimmed)
    expect(here.saved.mock.calls).toEqual([[trimmed]])
    expect(dispatch).not.toHaveBeenCalled()

    const replaced = recording({ filename: 'b.mp3', filesize: 200 })
    save(replaced)
    expect(dispatch.mock.calls).toEqual([[{ type: 'REMOVE', path: 'file' }]])
    expect(here.saved.mock.lastCall).toEqual([replaced])
    editor.file = undefined
    save({ ...replaced, sound: { startAt: 5 } })
    expect(dispatch).toHaveBeenCalledTimes(1)
  })

  it('leaves another file in the form that was chosen while the first was being saved', () => {
    const dispatch = vi.fn()
    editor.dispatch = dispatch
    const { rerender } = open(recording({ filesize: 100 }))
    editor.file = fileOf('c.mp3', 300)
    editor.saved = recording({ filename: 'b.mp3', filesize: 200 })
    rerender(draw())
    expect(dispatch).not.toHaveBeenCalled()
  })

  it('is told of a new recording’s save before the page moves on', () => {
    editor.id = undefined
    const { rerender } = open(null)
    expect(here.opened).not.toHaveBeenCalled()
    editor.saved = waiting()
    rerender(draw())
    expect(here.saved.mock.calls).toEqual([[editor.saved]])
  })

  it('is told which recording’s page is open, from first to last', () => {
    const { rerender, unmount } = open(waiting())
    editor.saved = waiting({ sound: { startAt: 5 } })
    rerender(draw())
    expect(here.opened.mock.calls).toEqual([[7]])
    expect(here.closed).not.toHaveBeenCalled()
    editor.saved = waiting({ id: 8 })
    rerender(draw())
    expect(here.closed.mock.calls).toEqual([[7]])
    expect(here.opened.mock.lastCall).toEqual([8])
    unmount()
    expect(here.closed.mock.lastCall).toEqual([8])
  })
})
