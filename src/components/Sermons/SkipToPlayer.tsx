'use client'
import React, { useState } from 'react'

import { useNowPlaying } from './player'

/**
 * Right after "Skip to main content": while the now-playing bar is open, a link that takes the
 * keyboard straight to it. The bar is last on the page (it sits at the bottom, under the footer),
 * so without this its seek, skip and close controls are a very long way of Tab presses away.
 * Hidden until it has focus, styled as the main skip link is.
 *
 * It also says "Now playing" once, politely, as a different sermon starts, for screen readers:
 * the bar appears far from where the visitor is. Not on pause or resume, and not on the same
 * sermon playing again.
 */
export const SkipToPlayer: React.FC = () => {
  const track = useNowPlaying()
  const src = track?.src
  const title = track?.title
  // The words change only when a different sermon (or none) is loaded, not on pause or resume
  const [announced, setAnnounced] = useState<{ src?: string; text: string }>({ text: '' })
  if (announced.src !== src) {
    setAnnounced({ src, text: src && title ? `Now playing: ${title}` : '' })
  }
  const announcement = announced.text

  return (
    <>
      {track && (
        <a
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-[60] focus:bg-white focus:px-4 focus:py-3 focus:font-heading focus:font-semibold focus:text-navy"
          href="#now-playing"
          onClick={(event) => {
            // Move the keyboard into the bar by script as well, as the address alone leaves it
            // behind in some browsers when the page has client-side routing
            const bar = document.getElementById('now-playing')
            if (bar) {
              event.preventDefault()
              bar.focus()
            }
          }}
        >
          Skip to the sermon player
        </a>
      )}
      <div className="sr-only" data-now-playing-announcer="" role="status">
        {announcement}
      </div>
    </>
  )
}
