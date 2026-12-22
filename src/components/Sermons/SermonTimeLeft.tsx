'use client'
import React from 'react'

import { Dot } from './Dot'
import { toggle, useProgress } from './player'
import { playButtonName, timeLeft } from './progress'

/**
 * A sermon's time left, among its details: "18:42 left" while it plays or is paused partway,
 * "18 min left · Resume" when it was started before and not finished, "Played" once it's finished,
 * and until then `fallback` (its length, "45 min"). It isn't a live region: it changes every
 * second while playing, and the play button says what's happening instead.
 */
export const SermonTimeLeft: React.FC<{
  /** Starts with a dot when there's something to show, to follow other details on its line */
  dot?: boolean
  fallback?: string
  /** The sermon's own page, for the now-playing bar */
  href?: string
  /** Who preached it, for the now-playing bar */
  speaker?: string | null
  /** The recording's address */
  src: string
  title: string
}> = ({ dot, fallback, href, speaker, src, title }) => {
  const progress = useProgress(src, 'second')
  const text = timeLeft(progress) ?? fallback
  if (!text) return null

  const resume = (event: React.MouseEvent<HTMLButtonElement>) => {
    // This button goes once the sermon plays, so the play button (now Pause) takes the focus
    const playButton = event.currentTarget
      .closest('[data-sermon-card]')
      ?.querySelector<HTMLElement>('[data-play-button]')
    toggle({ src, title, speaker, href, duration: progress.duration })
    playButton?.focus()
  }

  return (
    <>
      {dot && <Dot />}
      {/* With Resume it's long, so a narrow line may break before it, even after a Dot that keeps
          a length with the part before */}
      {progress.status === 'started' && <wbr />}
      <span className="whitespace-nowrap">
        {text}
        {progress.status === 'started' && (
          <>
            <Dot keepWithNext />
            {/* Named as the play button is when it would do the same */}
            <button
              aria-label={playButtonName(title, progress)}
              className="cursor-pointer font-semibold underline hover:no-underline"
              onClick={resume}
              type="button"
            >
              Resume
            </button>
          </>
        )}
      </span>
    </>
  )
}
