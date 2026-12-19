'use client'
import React, { useEffect, useId, useRef, useState } from 'react'

import { SPEEDS, setSpeed, useSpeed, type Speed } from './player'

/** "1.25×", as it's written */
const written = (speed: Speed) => `${speed}×`
/** "1.25 times", as it's spoken */
const spoken = (speed: Speed) => `${speed} times`

/**
 * The playback speed button, after Start over: it shows the current speed ("1×") and opens a short
 * menu of the speeds with the current one marked, as the WAI-ARIA menu button pattern has it. Down
 * and Up open it (on the current speed), the arrow keys, Home and End move, Enter or Space picks,
 * Escape closes it and puts the keyboard back on the button, and Tab or a click elsewhere closes it.
 * Screen readers hear "Playback speed, 1.25 times". The speed is the player's (./player.ts), kept
 * for the visit only.
 */
export const SpeedMenu: React.FC = () => {
  const speed = useSpeed()
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const items = useRef<(HTMLButtonElement | null)[]>([])
  // Which item the keyboard goes to once the menu is open
  const [first, setFirst] = useState(SPEEDS.indexOf(speed))
  const menuId = useId()

  const show = (at: number) => {
    setFirst(at)
    setOpen(true)
  }
  const close = (refocus: boolean) => {
    setOpen(false)
    if (refocus) button.current?.focus()
  }

  // The keyboard goes into the menu as it opens
  useEffect(() => {
    if (open) items.current[first]?.focus()
    // Only as it opens
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open])

  // A click or tap outside closes it
  useEffect(() => {
    if (!open) return
    const away = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false)
    }
    document.addEventListener('pointerdown', away)
    return () => document.removeEventListener('pointerdown', away)
  }, [open])

  const move = (to: number) => items.current[(to + SPEEDS.length) % SPEEDS.length]?.focus()

  return (
    <div
      className="relative"
      onBlur={(event) => {
        // The keyboard left both the button and the menu
        if (open && !root.current?.contains(event.relatedTarget as Node | null)) setOpen(false)
      }}
      ref={root}
    >
      <button
        aria-controls={open ? menuId : undefined}
        aria-expanded={open}
        aria-label={`Playback speed, ${spoken(speed)}`}
        aria-haspopup="menu"
        className="inline-flex h-10 min-w-10 shrink-0 cursor-pointer items-center justify-center rounded-full px-2 text-sm font-semibold tabular-nums transition-colors hover:bg-current/10 motion-reduce:transition-none"
        onClick={() => (open ? close(false) : show(SPEEDS.indexOf(speed)))}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') {
            event.preventDefault()
            show(SPEEDS.indexOf(speed))
          } else if (event.key === 'ArrowUp') {
            event.preventDefault()
            show(SPEEDS.length - 1)
          }
        }}
        ref={button}
        type="button"
      >
        <span aria-hidden="true">{written(speed)}</span>
      </button>
      {open && (
        <div
          aria-label="Playback speed"
          className="absolute bottom-full left-0 z-10 mb-1 min-w-28 rounded-md border border-navy/25 bg-white py-1 text-navy shadow-lg forced-colors:border-[CanvasText]"
          id={menuId}
          onKeyDown={(event) => {
            const at = items.current.indexOf(document.activeElement as HTMLButtonElement)
            switch (event.key) {
              case 'ArrowDown':
                move(at + 1)
                break
              case 'ArrowUp':
                move(at - 1)
                break
              case 'Home':
                move(0)
                break
              case 'End':
                move(SPEEDS.length - 1)
                break
              case 'Escape':
                close(true)
                break
              case 'Tab':
                // It goes on from the button, as the pattern has it
                close(true)
                return
              default:
                return
            }
            event.preventDefault()
          }}
          role="menu"
        >
          {SPEEDS.map((option, index) => (
            <button
              aria-checked={option === speed}
              className="flex min-h-10 w-full cursor-pointer items-center gap-2 px-3 text-left text-sm hover:bg-navy/10 focus-visible:bg-navy/10 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-navy aria-checked:font-bold"
              key={option}
              onClick={() => {
                setSpeed(option)
                close(true)
              }}
              ref={(element) => {
                items.current[index] = element
              }}
              role="menuitemradio"
              tabIndex={-1}
              type="button"
            >
              {/* A check beside the current speed, not only a weight, so forced colors show it */}
              <span aria-hidden="true" className="w-4 text-center">
                {option === speed ? '✓' : ''}
              </span>
              <span aria-hidden="true">{written(option)}</span>
              <span className="sr-only">{spoken(option)}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
