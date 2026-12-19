'use client'
import React, { useCallback, useEffect, useRef, useSyncExternalStore } from 'react'

import { cn } from '@/utilities/ui'
import { seek, type Track } from './player'
import { SermonControls } from './SermonControls'
import { SermonPlayButton } from './SermonPlayButton'

/**
 * The player's row, as tall before the page is interactive (the browser's own player, 54px in
 * Chrome) as after (the site's), so what's under it doesn't jump as the page becomes interactive:
 * - 84px while the row is narrower than 22rem: SermonControls puts the slider under its buttons
 *   when they have less than 18rem, which they do beside the 52px play button and its 12px gap
 * - 54px from 22rem below md, where the controls (40px) and the play button (52px) share one line
 * - 60px from md up, the play button's size there
 */
const ROW = 'flex min-h-[84px] items-center @min-[22rem]/listen:max-md:min-h-[54px] md:min-h-[60px]'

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

  return (
    // The row's height follows its own width (ROW)
    <div className="@container/listen">
      {ready ? (
        <div
          aria-label={`Recording of ${track.title}`}
          className={cn(ROW, 'gap-3 md:gap-4')}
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
      ) : (
        <div className={ROW}>
          {/* preload="none": recordings are large, and most visitors only read the page */}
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
        </div>
      )}
    </div>
  )
}
