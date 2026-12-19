'use client'
import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

import { seek, type Track } from './player'
import { SermonControls } from './SermonControls'
import { SermonPlayButton } from './SermonPlayButton'

/**
 * A sermon's own player, on its page: the cards' play button and the now-playing bar's controls,
 * on the one audio element they share (./player.ts), so the page shows the sermon wherever it's
 * up to, playing from a card or left to resume, and only one sermon ever plays.
 *
 * Until the page is interactive, and without JavaScript, it's the browser's own player instead,
 * of the stored file (`fallback`), which doesn't use or change the remembered place. Whatever it's
 * playing as the page becomes interactive carries on in the site's player, from there.
 */
export const SermonListen: React.FC<{
  /** The stored file's own address, for the browser's player */
  fallback?: string
  /** The site's address for downloading it, offered by a browser that can't play it */
  download?: string
  track: Track
}> = ({ download, fallback, track }) => {
  const ready = useSyncExternalStore(
    () => () => {},
    () => true,
    () => false,
  )
  const latest = useRef(track)
  useEffect(() => {
    latest.current = track
  })
  // The browser pauses a player taken off the page, as its own is once the page is interactive, so
  // a visitor who pressed play on it before then would hear it stop. As it goes, the site's player
  // takes over where it's up to (a recording at either address is the same), once React has
  // finished changing the page.
  const handOver = useCallback((native: HTMLAudioElement | null) => {
    if (!native) return
    return () => {
      if (native.paused) return
      const at = native.currentTime
      native.pause()
      queueMicrotask(() => seek(latest.current, at))
    }
  }, [])

  if (!ready) {
    return (
      // preload="none": recordings are large, and most visitors only read the page
      <audio
        aria-label={`Recording of ${track.title}`}
        className="w-full"
        controls
        preload="none"
        ref={handOver}
        src={fallback}
      >
        {download && <a href={download}>Download the recording</a>}
      </audio>
    )
  }

  return (
    <div
      aria-label={`Recording of ${track.title}`}
      className="flex items-center gap-3 md:gap-4"
      role="group"
    >
      <SermonPlayButton
        duration={track.duration}
        href={track.href ?? '#listen'}
        speaker={track.speaker}
        src={track.src}
        title={track.title}
      />
      <SermonControls className="flex-1" track={track} />
    </div>
  )
}
