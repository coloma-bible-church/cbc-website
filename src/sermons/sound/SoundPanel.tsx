'use client'
import { useConfig, useDocumentInfo, useField, useForm, useFormFields } from '@payloadcms/ui'
import type { GroupFieldClientProps } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react'

import { clock, positionText } from '@/components/Sermons/progress'
import { FieldWarning } from '@/fields/FieldWarning'
import type { SermonAudio } from '@/payload-types'

import { storedFileURL } from '../urls'
import {
  getWork,
  offer,
  opened,
  sameFile,
  saved as noteSaved,
  subscribe,
  type Work,
} from './browser/work'
import { originalKey, type Trim, trimOf } from './inUse'
import {
  copyTrim,
  keptWarning,
  loudnessLine,
  NOT_A_TIME,
  NOT_SAVED,
  parseClock,
  READY_HERE,
  secondsLeft,
  type Seen,
  soundState,
  spokenTime,
  STARTED_HERE,
  statusLine,
  TICKED_WARNING,
  timeLeftLine,
  unsavedWarning,
} from './status'

import './SoundPanel.scss'

/** How often the recording is asked for while its copy is waiting, being made or failed */
export const ASK_EVERY_MS = 5_000

const baseClass = 'sound-panel'

/** How long before the End the player is put, to hear the cut */
const BEFORE_END = 5

/** How far a pointer goes along the track before it's scrubbing, rather than a tap or a scroll */
const SCRUB_AFTER = 5

type Doc = Partial<SermonAudio>
/** The recording as last asked for, which stands until the next save */
type Asked = {
  since: Doc | undefined
  doc: Doc
  /** When the server answered, by its own clock, which the recording's times go by */
  now: number
  anotherRunning: boolean
  left?: number
}

/**
 * The cleaning up in this browser (./browser/work): hands it the file the form holds and each save,
 * and says how far it is where that's about this form or this recording.
 */
function useWorkHere() {
  const { initialData, savedDocumentData } = useDocumentInfo()
  const saved = savedDocumentData as Doc | undefined
  const { dispatchFields, getField } = useForm()
  const value = useFormFields(([fields]) => fields.file?.value)
  const file = value instanceof File ? value : undefined
  const work = useSyncExternalStore(subscribe, getWork, () => undefined)

  useEffect(() => {
    if (!file) return
    offer(file)
    return () => offer(undefined)
  }, [file])

  const savedId = saved?.id
  useEffect(() => (savedId === undefined ? undefined : opened(savedId)), [savedId])

  const last = useRef(saved)
  useEffect(() => {
    const before = last.current
    last.current = saved
    // As it was opened, or read again, which Payload does when someone comes back to a page: nothing
    // starts by looking at a recording
    if (!saved?.id || saved === before || saved === initialData) return
    const newFile =
      before?.id === saved.id &&
      (originalKey(before as SermonAudio) !== originalKey(saved as SermonAudio) ||
        before.filesize !== saved.filesize)
    // Payload leaves a saved file in the form, so the next save would send it all again as a new
    // one, and drop a trim chosen meanwhile
    const held = getField('file')?.value
    if (newFile && held instanceof File && held.size === saved.filesize) {
      dispatchFields({ type: 'REMOVE', path: 'file' })
    }
    noteSaved(saved as SermonAudio)
  }, [dispatchFields, getField, initialData, saved])

  return {
    /** While this browser holds the recording. A drawer has its id as text, but not the document. */
    holding: work?.id !== undefined && work.id === saved?.id ? work : undefined,
    /** While it works on the file that's been chosen, before that's saved */
    chosen: work?.file && file && sameFile(work.file, file) ? work : undefined,
  }
}

/**
 * The saved recording, asked for again and again while there's something to wait for. `work` is the
 * cleaning up in this browser while it holds the recording. Once it lets go, the recording is asked
 * for at once, and `held` stays until that's answered: what was last known of it is older.
 */
function useRecording(work: Work | undefined) {
  const { id, savedDocumentData } = useDocumentInfo()
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const saved = savedDocumentData as Doc | undefined
  const [asked, setAsked] = useState<Asked>()
  const current = asked && asked.since === saved ? asked : undefined
  const recording = current?.doc ?? saved
  const state = soundState(recording ?? {}, current?.now)
  const asking = id != null && ['waiting', 'running', 'failed'].includes(state)
  // Where the work was first and last seen, to judge how long the rest will take
  const seen = useRef<{ first: Seen; last: number }>(undefined)
  const holding = work !== undefined
  const [last, setLast] = useState<{ work: Work; since: Doc | undefined }>()
  if (work && (last?.work !== work || last.since !== saved)) setLast({ work, since: saved })
  const letGo = !holding && last !== undefined && last.since === saved

  useEffect(() => {
    if (!asking) return
    let stopped = false
    let timer: ReturnType<typeof setTimeout> | undefined
    const get = async (path: `/${string}`) => {
      const res = await fetch(formatAdminURL({ apiRoute, serverURL, path }), {
        credentials: 'include',
      })
      if (!res.ok) throw new Error(`${res.status}`)
      // By this device's clock, which may be minutes off, a claim of one minute could look over
      const now = Date.parse(res.headers.get('Date') ?? '') || Date.now()
      return { body: await res.json(), now }
    }
    const ask = async () => {
      try {
        const { body, now } = await get(`/sermon-audio/${id}?depth=0`)
        const doc = body as Doc
        const doing = soundState(doc, now)
        let anotherRunning = false
        if (doing === 'waiting') {
          const others = new URLSearchParams({
            'where[and][0][id][not_equals]': String(id),
            'where[and][1][cleaning.runningUntil][greater_than]': new Date(now).toISOString(),
            // Only the server's work makes others wait, and only its claims note a next try
            'where[and][2][cleaning.nextTryAt][exists]': 'true',
            depth: '0',
            limit: '1',
          })
          anotherRunning = (await get(`/sermon-audio?${others}`)).body.totalDocs > 0
        }
        if (stopped) return
        let left: number | undefined
        const progress = doc.cleaning?.progress ?? 0
        // Someone else has it once it goes back, and starts over at a pace of their own
        if (doing !== 'running' || progress < (seen.current?.last ?? 0)) seen.current = undefined
        if (doing === 'running') {
          const { first } = seen.current ?? { first: { at: Date.now(), progress } }
          seen.current = { first, last: progress }
          left = secondsLeft(first, progress)
        }
        setAsked({ since: saved, doc, now, anotherRunning, left })
        if (!holding) setLast(undefined)
      } catch {
        // Offline, say: the next time round asks again. Once this browser has let go, what it last
        // showed of its own work isn't true any more, so that goes meanwhile.
        if (!stopped && !holding) setLast(undefined)
      }
      if (!stopped) timer = setTimeout(ask, ASK_EVERY_MS)
    }
    if (letGo) void ask()
    else timer = setTimeout(ask, ASK_EVERY_MS)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }, [apiRoute, asking, holding, id, letGo, saved, serverURL])

  return {
    id,
    saved,
    recording,
    state,
    now: current?.now,
    anotherRunning: current?.anotherRunning,
    left: current?.left,
    held: work ?? (letGo && asking ? last.work : undefined),
  }
}

/** The recording's loudness along its length as one shape, or a plain bar until it's known */
function wavePath(waveform: unknown): string {
  const points = Array.isArray(waveform) ? (waveform as number[]) : []
  if (points.length < 2) return 'M0,42H600V58H0Z'
  const at = (value: number, i: number, side: 1 | -1) =>
    `${((i * 600) / (points.length - 1)).toFixed(1)},${(50 - side * Math.max(1, value / 2)).toFixed(1)}`
  const top = points.map((value, i) => at(value, i, 1))
  const bottom = points.map((value, i) => at(value, i, -1)).reverse()
  return `M${[...top, ...bottom].join('L')}Z`
}

/** One end of the trim: a slider over the track, dragged or moved with the arrow keys */
function Caliper({
  name,
  value,
  length,
  disabled,
  track,
  onMove,
  onRelease,
}: {
  name: 'Start' | 'End'
  value: number
  length: number
  disabled: boolean
  track: React.RefObject<HTMLDivElement | null>
  onMove: (seconds: number) => void
  onRelease: (seconds: number) => void
}) {
  // Where it's been moved to since it was taken hold of
  const moved = useRef<number>(undefined)
  const dragging = useRef(false)

  const move = (seconds: number) => {
    const to = Math.min(length, Math.max(0, Math.round(seconds)))
    moved.current = to
    onMove(to)
  }
  const release = () => {
    dragging.current = false
    if (moved.current !== undefined) onRelease(moved.current)
    moved.current = undefined
  }
  const keys: Record<string, (step: number) => number> = {
    ArrowLeft: (step) => value - step,
    ArrowDown: (step) => value - step,
    ArrowRight: (step) => value + step,
    ArrowUp: (step) => value + step,
    Home: () => 0,
    End: () => length,
  }

  return (
    <div
      aria-disabled={disabled || undefined}
      aria-label={name}
      aria-valuemax={length}
      aria-valuemin={0}
      aria-valuenow={Math.round(value)}
      aria-valuetext={spokenTime(value)}
      className={`${baseClass}__caliper ${baseClass}__caliper--${name.toLowerCase()}`}
      // A key can be let go of in another window, which says nothing here
      onBlur={release}
      onKeyDown={(event) => {
        const to = keys[event.key]
        if (!to || event.altKey || event.ctrlKey || event.metaKey) return
        event.preventDefault()
        if (!disabled) move(to(event.shiftKey ? 10 : 1))
      }}
      onKeyUp={(event) => {
        if (keys[event.key]) release()
      }}
      onPointerCancel={release}
      onPointerDown={(event) => {
        if (disabled || event.button > 0) return
        event.preventDefault()
        event.currentTarget.focus()
        event.currentTarget.setPointerCapture?.(event.pointerId)
        dragging.current = true
      }}
      onPointerMove={(event) => {
        const box = track.current?.getBoundingClientRect()
        if (dragging.current && box?.width) {
          move(((event.clientX - box.left) / box.width) * length)
        }
      }}
      onPointerUp={release}
      role="slider"
      style={{ left: `${(value / length) * 100}%` }}
      tabIndex={0}
    >
      <span aria-hidden="true" className={`${baseClass}__grip`}>
        {name}
      </span>
    </div>
  )
}

/**
 * Where the player is, as a slider of its own for the keyboard and screen readers. Pointers go
 * through it to the track.
 */
function PlayPosition({
  value,
  min,
  max,
  length,
  slider,
  onJump,
}: {
  value: number
  min: number
  max: number
  length: number
  slider: React.RefObject<HTMLDivElement | null>
  onJump: (seconds: number) => void
}) {
  const keys: Record<string, (step: number) => number> = {
    ArrowLeft: (step) => value - step,
    ArrowDown: (step) => value - step,
    ArrowRight: (step) => value + step,
    ArrowUp: (step) => value + step,
    Home: () => min,
    End: () => max,
  }

  return (
    <div
      aria-label="Play position"
      aria-valuemax={Math.floor(max)}
      aria-valuemin={Math.floor(min)}
      aria-valuenow={Math.floor(value)}
      aria-valuetext={spokenTime(value)}
      className={`${baseClass}__position`}
      onKeyDown={(event) => {
        const to = keys[event.key]
        if (!to || event.altKey || event.ctrlKey || event.metaKey) return
        event.preventDefault()
        onJump(to(event.shiftKey ? 30 : 5))
      }}
      ref={slider}
      role="slider"
      style={{ left: `${(value / length) * 100}%` }}
      tabIndex={0}
    />
  )
}

/** A caliper's time, to type or to move a second at a time */
function TimeBox({
  label,
  help,
  value,
  shown,
  disabled,
  readOnly,
  onType,
  onStep,
  onDone,
}: {
  label: string
  help: string
  /** What the field holds: nothing for the recording's own start or end */
  value: number | null | undefined
  /** Changes whenever a caliper moves it, which drops whatever was being typed */
  shown: string
  disabled: boolean
  readOnly: boolean
  onType: (seconds: number | null) => void
  onStep: (by: 1 | -1) => void
  onDone: () => void
}) {
  const id = useId()
  const [draft, setDraft] = useState<{ text: string; over: string }>()
  const [left, setLeft] = useState(false)
  // Typing stands until something else changes the time
  const typed = draft && (draft.over === shown || parseClock(draft.text) === value) ? draft : null
  const text = typed?.text ?? shown
  const unread = Boolean(typed?.text.trim()) && parseClock(text) === undefined

  const done = () => {
    setLeft(true)
    if (unread) return
    setDraft(undefined)
    if (typed) onDone()
  }

  return (
    <div className={`${baseClass}__time`}>
      <label className="field-label" htmlFor={id}>
        {label}
      </label>
      <div className={`${baseClass}__row`}>
        <input
          aria-describedby={`${id}-help`}
          aria-invalid={(left && unread) || undefined}
          autoComplete="off"
          className={`${baseClass}__input`}
          disabled={disabled}
          id={id}
          onBlur={done}
          onChange={(event) => {
            const { value: next } = event.target
            const seconds = parseClock(next)
            setLeft(false)
            setDraft({ text: next, over: shown })
            if (!next.trim()) onType(null)
            else if (seconds !== undefined) onType(seconds)
          }}
          onKeyDown={(event) => {
            // Not a save of the recording
            if (event.key !== 'Enter') return
            event.preventDefault()
            done()
          }}
          type="text"
          value={text}
        />
        {!readOnly &&
          ([-1, 1] as const).map((by) => (
            <button
              aria-label={`${by > 0 ? '+1 s' : '-1 s'} (${label})`}
              className={`${baseClass}__button`}
              disabled={disabled}
              key={by}
              onClick={() => {
                setDraft(undefined)
                onStep(by)
              }}
              type="button"
            >
              {by > 0 ? '+1 s' : '-1 s'}
            </button>
          ))}
      </div>
      <p className="field-description" id={`${id}-help`}>
        {help}
      </p>
      <FieldWarning message={left && unread ? NOT_A_TIME : undefined} />
    </div>
  )
}

/** A field of the sound group, as the config words it */
type Words = { name?: string; label?: unknown; admin?: { description?: unknown } }

/** The track, its calipers, the player and the switch, for a saved recording */
function Controls({
  fields,
  path,
  readOnly,
  saved,
  recording,
}: {
  fields: Words[]
  path: string
  readOnly: boolean
  saved: Doc
  recording: Doc
}) {
  const id = useId()
  const words = (name: string) => {
    const field = fields.find((each) => each.name === name)
    return { label: String(field?.label ?? ''), help: String(field?.admin?.description ?? '') }
  }
  const { value: startAt, setValue: setStart } = useField<number | null>({
    path: `${path}.startAt`,
  })
  const { value: endAt, setValue: setEnd } = useField<number | null>({ path: `${path}.endAt` })
  const { value: useOriginal, setValue: setUseOriginal } = useField<boolean>({
    path: `${path}.useOriginal`,
  })

  const audio = useRef<HTMLAudioElement>(null)
  const track = useRef<HTMLDivElement>(null)
  const positionSlider = useRef<HTMLDivElement>(null)
  // A pointer down on the track, and whether it has moved far enough to scrub
  const scrub = useRef<{ x: number; moving: boolean }>(undefined)
  // Where the player last was, at once, so a jump past the End isn't taken for playing up to it
  const last = useRef(0)
  // Whether someone chose the place, which Play then keeps to
  const jumped = useRef(false)
  // Where the player is, in seconds along the original
  const [position, setPosition] = useState(0)
  // Whether it's playing, or will be once its file has loaded
  const [playing, setPlaying] = useState(false)
  // The trim from before the caliper now being moved, which chooses the file until it's let go of
  const [held, setHeld] = useState<Trim>()
  const [heard, setHeard] = useState(0)

  const duration = saved.duration || heard
  const length = Math.floor(duration)
  const sound = { startAt, endAt, useOriginal }
  const chosen = trimOf(sound, duration)
  const { cleaned } = recording
  const made = copyTrim(cleaned?.madeFrom)
  // The copy, for as long as it has everything the trim keeps
  const { start = 0, end = Infinity } = held ?? chosen
  const copy =
    !useOriginal && cleaned?.url && start >= (made.start ?? 0) && end <= (made.end ?? Infinity)
      ? cleaned.url
      : undefined
  const src = copy ?? storedFileURL(saved.url)
  // Where the file being played starts in the original
  const offset = copy ? (made.start ?? 0) : 0
  // Where it ends: a copy has no more of the recording than it was made with
  const until = (copy && made.end) || duration
  const at = Math.min(Math.max(position, offset), until || Infinity)
  // Where a visitor's copy would start and end, which the player keeps to in either file
  const kept = useOriginal ? {} : chosen
  const off = readOnly || Boolean(useOriginal)

  const seek = (seconds: number) => {
    const to = Math.max(0, seconds)
    last.current = to
    jumped.current = false
    setPosition(to)
    if (audio.current?.readyState) audio.current.currentTime = Math.max(0, to - offset)
  }
  const startValue = Math.min(startAt ?? 0, length)
  const endValue = Math.min(endAt ?? length, length)
  // Empty stands for the recording's own start or end. A caliper and the buttons stay inside the
  // recording; what's typed is taken as it is until the box is left, so it doesn't change mid-word.
  const changeStart = (seconds: number | null) =>
    setStart(seconds === null || seconds <= 0 ? null : Math.min(seconds, length || seconds))
  const changeEnd = (seconds: number | null) =>
    setEnd(seconds === null || (length && seconds >= length) ? null : seconds)
  const hearStart = (seconds: number) => seek(seconds)
  const hearEnd = (seconds: number) => seek(seconds - BEFORE_END)
  /** To anywhere on the track, or the nearest place the file being played has */
  const jump = (seconds: number) => {
    seek(Math.min(Math.max(seconds, offset), until))
    jumped.current = true
  }
  const jumpToPointer = (clientX: number) => {
    const box = track.current?.getBoundingClientRect()
    if (!box?.width) return
    positionSlider.current?.focus({ preventScroll: true })
    jump(((clientX - box.left) / box.width) * length)
  }

  const playOn = () => {
    setPlaying(true)
    audio.current?.play()?.catch((error: Error) => {
      // Aborted by a pause or by another file, which have seen to it themselves
      if (error.name !== 'AbortError') setPlaying(false)
    })
  }
  const stop = () => {
    setPlaying(false)
    audio.current?.pause()
  }
  const play = () => {
    if (playing) return stop()
    // From the start a visitor gets, once the file has played out, or when the player is outside
    // what they'd hear and nobody put it there
    const outside = at < (kept.start ?? 0) || at >= (kept.end ?? Infinity)
    if (audio.current?.ended || (outside && !jumped.current)) seek(kept.start ?? 0)
    // A file that failed plays only once it's loaded again
    if (audio.current?.error) audio.current.load()
    playOn()
  }

  const cut = keptWarning(sound, duration)
  const percent = (seconds: number) => (duration ? (seconds / duration) * 600 : 0)

  return (
    <>
      <fieldset className={`${baseClass}__trim`}>
        <legend className="field-label">Cut off the beginning or the end</legend>
        <div className={`${baseClass}__track${useOriginal ? ` ${baseClass}__track--off` : ''}`}>
          <div className={`${baseClass}__scale`} ref={track}>
            <svg
              aria-hidden="true"
              className={`${baseClass}__wave`}
              focusable="false"
              onPointerCancel={() => (scrub.current = undefined)}
              onPointerDown={(event) => {
                if (event.button > 0 || !length) return
                event.preventDefault()
                event.currentTarget.setPointerCapture?.(event.pointerId)
                scrub.current = { x: event.clientX, moving: false }
              }}
              onPointerMove={(event) => {
                const held = scrub.current
                if (!held) return
                held.moving ||= Math.abs(event.clientX - held.x) >= SCRUB_AFTER
                if (held.moving) jumpToPointer(event.clientX)
              }}
              onPointerUp={(event) => {
                if (scrub.current) jumpToPointer(event.clientX)
                scrub.current = undefined
              }}
              preserveAspectRatio="none"
              viewBox="0 0 600 100"
            >
              <path d={wavePath(recording.cleaning?.waveform)} />
              {kept.start !== undefined && (
                <rect
                  className={`${baseClass}__dim`}
                  height="100"
                  width={percent(kept.start)}
                  x="0"
                  y="0"
                />
              )}
              {kept.end !== undefined && (
                <rect
                  className={`${baseClass}__dim`}
                  height="100"
                  width={600 - percent(kept.end)}
                  x={percent(kept.end)}
                  y="0"
                />
              )}
            </svg>
            {length > 0 && (
              <>
                {/* Before the calipers, so they lie over it */}
                <PlayPosition
                  length={length}
                  max={until}
                  min={offset}
                  onJump={jump}
                  slider={positionSlider}
                  value={at}
                />
                <Caliper
                  disabled={off}
                  length={length}
                  name="Start"
                  onMove={(seconds) => {
                    setHeld((trim) => trim ?? chosen)
                    changeStart(seconds)
                  }}
                  onRelease={(seconds) => {
                    setHeld(undefined)
                    hearStart(seconds)
                  }}
                  track={track}
                  value={startValue}
                />
                <Caliper
                  disabled={off}
                  length={length}
                  name="End"
                  onMove={(seconds) => {
                    setHeld((trim) => trim ?? chosen)
                    changeEnd(seconds)
                  }}
                  onRelease={(seconds) => {
                    setHeld(undefined)
                    hearEnd(seconds)
                  }}
                  track={track}
                  value={endValue}
                />
              </>
            )}
          </div>
        </div>
        <div className={`${baseClass}__times`}>
          <TimeBox
            {...words('startAt')}
            disabled={off}
            onDone={() => {
              if (length && (startAt ?? 0) > length) changeStart(length)
              hearStart(Math.min(startAt ?? 0, length || Infinity))
            }}
            onStep={(by) => {
              const to = Math.max(0, Math.round(startValue) + by)
              changeStart(to)
              hearStart(Math.min(to, length || to))
            }}
            onType={(seconds) => setStart(seconds || null)}
            readOnly={readOnly}
            shown={startAt == null ? '' : clock(startAt)}
            value={startAt}
          />
          <TimeBox
            {...words('endAt')}
            disabled={off}
            onDone={() => {
              if (length && (endAt ?? 0) >= length) changeEnd(null)
              hearEnd(Math.min(endAt ?? length, length || Infinity))
            }}
            onStep={(by) => {
              const to = Math.max(0, Math.round(endValue) + by)
              changeEnd(to)
              hearEnd(Math.min(to, length || to))
            }}
            onType={(seconds) => setEnd(seconds)}
            readOnly={readOnly}
            shown={endAt == null ? '' : clock(endAt)}
            value={endAt}
          />
        </div>
        <FieldWarning message={cut} />
      </fieldset>

      <div className={`${baseClass}__player`}>
        {/* One element for every file, so a browser that let it play once lets it play on */}
        <audio
          // Another file starts out paused, without a word
          onEmptied={() => playing && playOn()}
          onError={stop}
          onLoadedMetadata={(event) => {
            const element = event.currentTarget
            if (!saved.duration && Number.isFinite(element.duration)) {
              setHeard(element.duration + offset)
            }
            element.currentTime = Math.max(0, position - offset)
          }}
          // Said a little late: by then someone may have pressed the button again
          onPause={(event) => setPlaying(!event.currentTarget.paused)}
          onPlay={(event) => setPlaying(!event.currentTarget.paused)}
          onTimeUpdate={(event) => {
            const element = event.currentTarget
            // Another file, at 0 until it has loaded
            if (!element.readyState) return
            const now = offset + element.currentTime
            // Stops where a visitor's copy would, to hear the cut, but not at a caliper on its way
            if (!held && kept.end !== undefined && last.current < kept.end && now >= kept.end) {
              stop()
              // Played out, so the next Play starts over
              jumped.current = false
            }
            last.current = now
            setPosition(now)
          }}
          preload="metadata"
          ref={audio}
          src={src}
        />
        <button className={`${baseClass}__button ${baseClass}__play`} onClick={play} type="button">
          {playing ? 'Pause' : 'Play'}
        </button>
        <span className={`${baseClass}__clock`}>{positionText(at, duration)}</span>
        <span>{copy ? 'Playing the cleaned-up copy' : 'Playing the original'}</span>
      </div>

      <div className={`${baseClass}__switch`}>
        <label className={`field-label ${baseClass}__check`}>
          <input
            aria-describedby={`${id}-switch`}
            checked={Boolean(useOriginal)}
            disabled={readOnly}
            onChange={(event) => setUseOriginal(event.target.checked)}
            type="checkbox"
          />
          {words('useOriginal').label}
        </label>
        <p className="field-description" id={`${id}-switch`}>
          {words('useOriginal').help}
        </p>
        {/* What comes and goes with a tick is all below the box, which stays put for the next click */}
        <FieldWarning
          message={
            useOriginal && (startAt != null || endAt != null)
              ? TICKED_WARNING
              : // With the copy as last asked for, which may be newer than the last save
                unsavedWarning(sound, { sound: saved.sound, cleaned }, duration)
          }
        />
      </div>
    </>
  )
}

/**
 * The Sound part of a recording's page: what was done to make its cleaned-up copy, or how far that
 * is, here or on the website; one track to trim it on and listen to what a visitor will hear; and
 * the switch back to the original. It only warns: nothing here stops a save.
 */
export function SoundPanel({ field, path, readOnly }: GroupFieldClientProps) {
  const id = useId()
  const { holding, chosen } = useWorkHere()
  const {
    id: recordingId,
    saved,
    recording,
    state,
    now,
    anotherRunning,
    left,
    held,
  } = useRecording(holding)
  const exists = recordingId != null && saved && recording

  let status = NOT_SAVED
  let numbers: string | undefined
  // How far the bar is, while there's one
  let bar: { progress: number; secondsLeft?: number } | undefined
  if (exists && held) {
    status = statusLine(recording, { onThisDevice: true })
    bar = held
  } else if (chosen) {
    // In place of what the recording's old file has, if this one replaces it
    status = chosen.made ? READY_HERE : STARTED_HERE
    bar = chosen.made ? undefined : chosen
  } else if (exists) {
    status = statusLine(recording, { anotherRunning, now })
    if (state === 'done' && recording.cleaned) numbers = loudnessLine(recording.cleaned)
    if (state === 'waiting') bar = { progress: 0 }
    if (state === 'running') {
      bar = { progress: Math.round(recording.cleaning?.progress ?? 0), secondsLeft: left }
    }
  }

  return (
    <div className={`field-type ${baseClass}`}>
      <h3 className={`${baseClass}__heading`}>{String(field.label ?? 'Sound')}</h3>
      <div className={`${baseClass}__status`} role="status">
        <p>{status}</p>
        {numbers && <p className={`${baseClass}__numbers`}>{numbers}</p>}
      </div>
      {bar && (
        <div className={`${baseClass}__progress`}>
          <label className="field-label" htmlFor={id}>
            Cleaning up
          </label>
          <progress id={id} max={100} value={bar.progress}>
            {bar.progress}%
          </progress>
          <span>
            {bar.progress}%{bar.secondsLeft !== undefined && ` · ${timeLeftLine(bar.secondsLeft)}`}
          </span>
        </div>
      )}
      {exists && (
        <Controls
          // A new file starts its player afresh
          key={saved.filename}
          fields={field.fields as Words[]}
          path={path}
          readOnly={Boolean(readOnly)}
          recording={recording}
          saved={saved}
        />
      )}
    </div>
  )
}
