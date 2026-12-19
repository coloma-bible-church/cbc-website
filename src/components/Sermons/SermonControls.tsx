'use client'
import React, { useEffect, useRef, useState } from 'react'

import { SkipBack15Icon, SkipForward30Icon, StartOverIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'
import { SKIP_BACK, SKIP_FORWARD, seek, skip, startOver, useProgress, type Track } from './player'
import { clock, positionText } from './progress'

/** A round button for an icon, faintly filled on hover in the color of its text */
export const ICON_BUTTON =
  'inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full transition-colors hover:bg-current/10 motion-reduce:transition-none'

/**
 * The seek slider, with the time played before it and the time left after it. The slider moves as
 * it's dragged and the sermon goes there when it's let go (or at each key press), so dragging
 * doesn't jump the audio about. It lays itself out by its own width: the times beside it where
 * there's room, under it where there isn't, so a phone's slider can be as wide as possible.
 */
const SeekSlider: React.FC<{ className?: string; track: Track }> = ({ className, track }) => {
  const place = useProgress(track.src, 'place')
  // Where it's being dragged to, until it's let go
  const [dragged, setDragged] = useState<number>()
  const input = useRef<HTMLInputElement>(null)
  const latest = useRef(track)
  useEffect(() => {
    latest.current = track
  })

  // The native change event comes when the slider is let go, or a key moves it; React's onChange
  // follows every move
  useEffect(() => {
    const slider = input.current
    if (!slider) return
    const commit = () => {
      seek(latest.current, Number(slider.value))
      setDragged(undefined)
    }
    slider.addEventListener('change', commit)
    return () => slider.removeEventListener('change', commit)
  }, [])

  const length = place.duration || Math.round(track.duration ?? 0)
  const position = Math.min(dragged ?? place.position, length || Infinity)
  const played = length ? (position / length) * 100 : 0

  return (
    // The container its layout follows, and inside it (as a container can't style itself) the grid
    <div className={cn('@container/seek min-w-0', className)}>
      <div className="grid grid-cols-2 items-center text-xs tabular-nums @xs/seek:grid-cols-[auto_minmax(0,1fr)_auto]">
        <input
          aria-label={`Position in ${track.title}`}
          aria-valuetext={length ? positionText(position, length) : clock(position)}
          className="seek-slider col-span-2 w-full @xs/seek:col-span-1 @xs/seek:col-start-2 @xs/seek:row-start-1"
          disabled={!length}
          max={length}
          min={0}
          onBlur={() => setDragged(undefined)}
          onChange={(event) => {
            if (event.nativeEvent.type === 'input') setDragged(Number(event.target.value))
          }}
          ref={input}
          step={1}
          style={{ '--played': `${played}%` } as React.CSSProperties}
          type="range"
          value={Math.floor(position)}
        />
        {/* Not live regions: they change every second, and the slider says where it is */}
        <span className="@xs/seek:col-start-1 @xs/seek:row-start-1 @xs/seek:mr-3 @xs/seek:text-sm">
          {clock(position)}
        </span>
        {length > 0 && (
          <span className="text-right @xs/seek:col-start-3 @xs/seek:row-start-1 @xs/seek:ml-3 @xs/seek:text-sm">
            <span aria-hidden="true">−</span>
            {clock(length - position)}
            <span className="sr-only"> left</span>
          </span>
        )}
      </div>
    </div>
  )
}

/**
 * The player's controls beside its play button, the same in the now-playing bar and on a sermon's
 * own page: back 15 seconds, forward 30, Start over, and the seek slider. They work any sermon: on
 * one that isn't playing they start it from that place. They lay themselves out by their own width,
 * in one row where there's room and the slider under the buttons where there isn't.
 */
export const SermonControls: React.FC<{ className?: string; track: Track }> = ({
  className,
  track,
}) => (
  <div className={cn('@container/controls min-w-0', className)}>
    <div className="flex flex-wrap items-center gap-x-1 gap-y-1">
      <button className={ICON_BUTTON} onClick={() => skip(track, -SKIP_BACK)} type="button">
        <SkipBack15Icon />
        <span className="sr-only">Back {SKIP_BACK} seconds</span>
      </button>
      <button className={ICON_BUTTON} onClick={() => skip(track, SKIP_FORWARD)} type="button">
        <SkipForward30Icon />
        <span className="sr-only">Forward {SKIP_FORWARD} seconds</span>
      </button>
      {/* Its words show where there's room for them */}
      <button
        className={cn(ICON_BUTTON, '@lg/controls:w-auto @lg/controls:gap-1.5 @lg/controls:px-3')}
        onClick={() => startOver(track)}
        type="button"
      >
        <StartOverIcon />
        <span className="sr-only text-sm font-semibold @lg/controls:not-sr-only">Start over</span>
      </button>
      <SeekSlider
        className="basis-full @2xs/controls:ml-2 @2xs/controls:flex-1 @2xs/controls:basis-0"
        track={track}
      />
    </div>
  </div>
)
