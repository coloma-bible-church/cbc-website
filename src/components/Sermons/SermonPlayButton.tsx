'use client'
import { Pause, Play } from 'lucide-react'
import Link from 'next/link'
import React, { useSyncExternalStore } from 'react'

import { cn } from '@/utilities/ui'

// One audio element for the whole page, so starting a sermon stops the one before it. Created on
// the first click, and never preloaded: recordings are large and most visitors only read the list.
let audio: HTMLAudioElement | undefined
let playing: string | undefined
const listeners = new Set<() => void>()

const setPlaying = (src?: string) => {
  playing = src
  listeners.forEach((listener) => listener())
}
const subscribe = (listener: () => void) => {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function toggle(src: string) {
  if (!audio) {
    audio = new Audio()
    audio.preload = 'none'
    audio.addEventListener('ended', () => setPlaying(undefined))
    audio.addEventListener('pause', () => setPlaying(undefined))
    audio.addEventListener('error', () => setPlaying(undefined))
  }
  if (playing === src) {
    audio.pause()
    return
  }
  audio.pause()
  audio.src = src
  setPlaying(src)
  audio.play().catch(() => setPlaying(undefined))
}

/** The round play button of a sermon in a list */
export const SermonPlayButton: React.FC<{
  className?: string
  /** The sermon's own page: where the button goes without JavaScript, or without a recording */
  href: string
  /** The recording's address, if it has one */
  src?: string
  title: string
}> = ({ className, href, src, title }) => {
  // Until the page is interactive, the button is a link to the sermon, where the player is
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const isPlaying = useSyncExternalStore(
    subscribe,
    () => Boolean(src) && playing === src,
    () => false,
  )

  const circle = cn(
    'flex size-[3.25rem] shrink-0 items-center justify-center rounded-full bg-accent text-navy transition-colors hover:bg-accent-hover motion-reduce:transition-none md:size-[3.75rem]',
    className,
  )

  // No recording: nothing to play, so nothing that looks like it plays
  if (!src) {
    return (
      <span
        aria-hidden="true"
        className={cn(circle, 'bg-light-gray text-navy/40 hover:bg-light-gray')}
      >
        <Play className="size-5 fill-current" />
      </span>
    )
  }

  if (!ready) {
    return (
      <Link aria-label={`Listen to ${title}`} className={circle} href={`${href}#listen`}>
        <Play aria-hidden="true" className="size-5 fill-current md:size-[1.375rem]" />
      </Link>
    )
  }

  return (
    <button
      aria-label={`${isPlaying ? 'Pause' : 'Play'} ${title}`}
      className={circle}
      onClick={() => toggle(src)}
      type="button"
    >
      {isPlaying ? (
        <Pause aria-hidden="true" className="size-5 fill-current md:size-[1.375rem]" />
      ) : (
        <Play aria-hidden="true" className="size-5 fill-current md:size-[1.375rem]" />
      )}
    </button>
  )
}
