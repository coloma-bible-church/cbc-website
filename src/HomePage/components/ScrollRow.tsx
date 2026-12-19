'use client'
import React, { useEffect, useRef, useState } from 'react'

/**
 * A row that scrolls sideways when its contents are wider than it is. Only while it does, it's a
 * labeled region and a tab stop, so a keyboard can scroll it; a row that fits has neither, so
 * there's no stop that does nothing. The server's markup has neither, as from md up the row fits.
 */
export function ScrollRow({
  children,
  label,
  ...row
}: React.HTMLAttributes<HTMLDivElement> & {
  children: React.ReactNode
  /** The region's name while it scrolls */
  label: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [scrolls, setScrolls] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (!element) return
    const measure = () => setScrolls(element.scrollWidth > element.clientWidth)
    measure()
    // Every browser the site supports has it; without it (an old one, or a test's DOM), the first
    // measure stands
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure)
    observer.observe(element)
    for (const child of Array.from(element.children)) observer.observe(child)
    return () => observer.disconnect()
  }, [])

  return (
    <div
      {...row}
      aria-label={scrolls ? label : undefined}
      ref={ref}
      role={scrolls ? 'region' : undefined}
      tabIndex={scrolls ? 0 : undefined}
    >
      {children}
    </div>
  )
}
