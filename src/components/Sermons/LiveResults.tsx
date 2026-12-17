'use client'
import React, { createContext, useContext, useMemo, useTransition } from 'react'

import { cn } from '@/utilities/ui'

type LiveSearchContext = { pending: boolean; start: React.TransitionStartFunction }

const Context = createContext<LiveSearchContext | null>(null)

/** Shares whether a search is loading between the form, which starts it, and the results */
export const LiveSearchProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [pending, start] = useTransition()
  const value = useMemo(() => ({ pending, start }), [pending, start])
  return <Context.Provider value={value}>{children}</Context.Provider>
}

/** The search's loading state, or nothing outside a LiveSearchProvider */
export const useLiveSearch = () => useContext(Context)

/**
 * The list and its pages, dimmed a little and marked busy while a search is loading. The old results stay in
 * place until the new ones arrive, so the page doesn't jump. The count (a live region) is outside,
 * as a screen reader may hold back an announcement made inside a busy area.
 */
export const LiveResults: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const pending = useContext(Context)?.pending ?? false
  return (
    <div
      aria-busy={pending}
      className={cn(
        'transition-opacity duration-200 motion-reduce:transition-none',
        pending && 'opacity-60',
      )}
    >
      {children}
    </div>
  )
}
