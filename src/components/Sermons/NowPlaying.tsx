'use client'
import Link from '@/components/Link'
import React from 'react'

import { ThinCloseIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'
import { close, useNowPlaying } from './player'
import { ICON_BUTTON, SermonControls } from './SermonControls'
import { SermonPlayButton } from './SermonPlayButton'

/**
 * The now-playing bar along the bottom of every page, from a sermon's first play until the visitor
 * closes it, so what's playing can always be paused or stopped as they go round the site. It shows
 * whatever sermon the player has (./player.ts), which client-side navigation keeps; a full page
 * load starts with nothing playing, and the cards' Resume carries on from there.
 *
 * Navy, with the cards' play button and the player's controls (SermonControls), as Josh's design
 * has no such bar. On a phone, two rows: the play button, title and Close, then the controls. From
 * the md breakpoint, one row in the page's width. It's sticky, last on the page: it stays at the
 * bottom of the window while there's more page below, and at the very end it sits under the footer
 * rather than over it. It sits under the header (z-40), and so under the phone menu, which is
 * inside the header and covers the whole page.
 */
export const NowPlaying: React.FC = () => {
  const track = useNowPlaying()
  if (!track) return null

  return (
    <section
      aria-label="Now playing"
      className="band-navy sticky bottom-0 z-30 border-t border-white/15 bg-navy pb-[env(safe-area-inset-bottom)] text-white shadow-[0_-6px_24px_rgb(26_48_73/0.2)] focus:outline-none print:hidden"
      // close() (./player.ts) moves the keyboard out of the bar by this, as the bar goes
      data-now-playing=""
      // The "Skip to the sermon player" link (./SkipToPlayer) lands here
      id="now-playing"
      tabIndex={-1}
    >
      <div className="container grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 py-2 md:flex md:gap-x-5 md:py-3">
        <SermonPlayButton
          className="md:size-[3.25rem]"
          duration={track.duration}
          href={track.href ?? '/sermons'}
          speaker={track.speaker}
          src={track.src}
          title={track.title}
        />
        <div className="min-w-0 md:w-44 md:shrink-0 lg:w-64 xl:w-80">
          {/* The link cuts a long title short itself: inside a paragraph that did, its focus
              outline (outside it) was cut off too */}
          <p
            className={cn(
              'font-heading text-sm leading-snug font-semibold md:text-base',
              !track.href && 'truncate',
            )}
          >
            {track.href ? (
              <Link
                className="inline-block max-w-full truncate align-top hover:underline"
                href={track.href}
              >
                {track.title}
              </Link>
            ) : (
              track.title
            )}
          </p>
          {track.speaker && (
            <p className="truncate text-xs leading-snug text-white/75 md:text-sm">
              {track.speaker}
            </p>
          )}
        </div>
        <SermonControls className="col-span-3 row-start-2 md:flex-1" track={track} />
        <button
          className={cn(ICON_BUTTON, 'col-start-3 row-start-1')}
          onClick={close}
          type="button"
        >
          <ThinCloseIcon />
          <span className="sr-only">Close player</span>
        </button>
      </div>
    </section>
  )
}
