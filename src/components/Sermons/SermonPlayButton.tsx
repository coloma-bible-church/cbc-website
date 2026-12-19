'use client'
import Link from '@/components/Link'
import React, { useId, useSyncExternalStore } from 'react'

import { cn } from '@/utilities/ui'
import { useProgress, toggle } from './player'
import {
  RING_DASH,
  RING_RADIUS,
  RING_WIDTH,
  playButtonName,
  progressDescription,
  ringOffset,
  type Progress,
} from './progress'

type Drawing = 'watch' | 'home'

// Josh's play triangles (design/figma/icons/play-triangle-watch.svg and play-triangle.svg), where
// he drew them in his play buttons, in the button's 52-unit square: the Watch page's (the sermon
// lists) scaled down from its 60.38-unit circle, and the home page's as drawn
const TRIANGLES: Record<Drawing, React.SVGProps<SVGPathElement>> = {
  watch: {
    d: 'M42.59 28.77L24.49 39.17L24.49 18.27L42.59 28.77Z',
    transform: `translate(26 26) scale(${52 / 60.38}) translate(-30.19 -29.37)`,
  },
  home: { d: 'M36.7 25.4L21.1 34.7L21.1 16.2L36.7 25.4Z' },
}

// The design has no pause icon: two bars as tall as the triangle and level with it, centered
const PAUSE = 'M18.5 16.5H23.5V34.5H18.5ZM28.5 16.5H33.5V34.5H28.5Z'

/**
 * What's drawn on the button: the play triangle or the pause bars, and once the sermon is started,
 * a thin ring just inside the edge, filled as far as it's been played. The ring draws only when
 * its arc has grown about half a pixel (player.ts), and eases there unless motion is reduced.
 */
const Face: React.FC<{ drawing: Drawing; progress?: Progress }> = ({ drawing, progress }) => (
  <svg aria-hidden="true" className="size-full" fill="currentColor" viewBox="0 0 52 52">
    {progress && progress.status !== 'new' && (
      <g fill="none" stroke="currentColor" strokeWidth={RING_WIDTH} transform="rotate(-90 26 26)">
        {/* The whole ring, faint, so the arc reads as part of it */}
        <circle cx="26" cy="26" r={RING_RADIUS} strokeOpacity={0.15} />
        <circle
          className="transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none"
          cx="26"
          cy="26"
          data-ring=""
          r={RING_RADIUS}
          strokeDasharray={RING_DASH}
          strokeDashoffset={ringOffset(progress)}
        />
      </g>
    )}
    {progress?.status === 'playing' ? <path d={PAUSE} /> : <path {...TRIANGLES[drawing]} />}
  </svg>
)

/**
 * The round play button of a sermon, which plays it in place: in the lists, on the sermon's own
 * page, and in the now-playing bar
 */
export const SermonPlayButton: React.FC<{
  className?: string
  /** Which of Josh's play buttons: the sermon lists' (the default) or the home page's */
  drawing?: Drawing
  /** The recording's length in seconds, until the recording itself says */
  duration?: number | null
  /** The sermon's own page: where the button goes without JavaScript, or without a recording */
  href: string
  /** Who preached it, for the now-playing bar and the lock screen */
  speaker?: string | null
  /** The recording's address, if it has one */
  src?: string
  title: string
}> = ({ className, drawing = 'watch', duration, href, speaker, src, title }) => {
  // Until the page is interactive, the button is a link to the sermon, where the player is
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const progress = useProgress(src, 'ring')
  const descriptionId = useId()

  const circle = cn(
    'flex size-[3.25rem] shrink-0 cursor-pointer rounded-full bg-accent text-navy transition-colors hover:bg-accent-hover motion-reduce:transition-none md:size-[3.75rem]',
    className,
  )

  // No recording: nothing to play, so nothing that looks like it plays
  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={cn(circle, 'cursor-auto bg-light-gray text-navy/40 hover:bg-light-gray')}
      >
        <Face drawing={drawing} />
      </span>
    )
  }

  if (!ready) {
    return (
      <Link aria-label={`Listen to ${title}`} className={circle} href={`${href}#listen`}>
        <Face drawing={drawing} />
      </Link>
    )
  }

  // "7 of 25 minutes played", read after the button's name; it changes at most once a minute
  const description = progressDescription(progress)
  return (
    <>
      <button
        aria-describedby={description ? descriptionId : undefined}
        aria-label={playButtonName(title, progress)}
        className={circle}
        data-play-button=""
        onClick={() => toggle({ src, title, speaker, href, duration })}
        type="button"
      >
        <Face drawing={drawing} progress={progress} />
      </button>
      {description && (
        <span hidden id={descriptionId}>
          {description}
        </span>
      )}
    </>
  )
}
