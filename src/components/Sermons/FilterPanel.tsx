'use client'
import React, { useState } from 'react'

import { ChevronDownIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'

/**
 * The sermon filters, folded behind a "Filter sermons" button below the lg breakpoint (from lg up
 * the fields are always shown and the button is hidden). The server decides the starting state from
 * the address: open when a filter is on, closed otherwise.
 *
 * Without JavaScript the button can't work, so a <noscript> style shows the fields and hides the
 * button. The fields stay in the form even when folded, so a search still sends them.
 */
export const FilterPanel: React.FC<{
  activeCount: number
  children: React.ReactNode
  defaultOpen: boolean
}> = ({ activeCount, children, defaultOpen }) => {
  const [open, setOpen] = useState(defaultOpen)
  return (
    <>
      <noscript>
        <style>
          {
            '.sermon-filter-toggle{display:none!important}.sermon-filter-panel{display:grid!important}'
          }
        </style>
      </noscript>
      <div className="sermon-filter-toggle flex items-center gap-4 md:col-span-2 lg:hidden">
        <button
          aria-controls="sermon-filter-panel"
          aria-expanded={open}
          // The buttons' type (Poppins SemiBold 14) and square corners, at a phone's 44px
          className="inline-flex h-11 items-center gap-2 border border-navy px-4 font-heading text-button font-semibold text-navy hover:bg-navy/5"
          onClick={() => setOpen((value) => !value)}
          type="button"
        >
          Filter sermons
          <ChevronDownIcon
            className={cn(
              'transition-transform motion-reduce:transition-none',
              open && 'rotate-180',
            )}
          />
        </button>
        {!open && activeCount > 0 && (
          <span className="text-sm text-navy">
            {activeCount} {activeCount === 1 ? 'filter' : 'filters'} on
          </span>
        )}
      </div>
      <div
        className={cn(
          'sermon-filter-panel grid gap-x-6 gap-y-4 md:col-span-2 md:grid-cols-2 lg:contents',
          !open && 'max-lg:hidden',
        )}
        id="sermon-filter-panel"
      >
        {children}
      </div>
    </>
  )
}
