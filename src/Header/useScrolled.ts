'use client'

import { useSyncExternalStore } from 'react'

import { SCROLL_THRESHOLD } from './scrollState'

const subscribe = (onChange: () => void) => {
  window.addEventListener('scroll', onChange, { passive: true })
  return () => window.removeEventListener('scroll', onChange)
}

/**
 * Whether the page has scrolled down from the top. Re-renders only when that changes, not on
 * every scroll event. The server, which can't know, says no.
 */
export function useScrolled(threshold = SCROLL_THRESHOLD): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.scrollY > threshold,
    () => false,
  )
}
