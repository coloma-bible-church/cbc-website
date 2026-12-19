'use client'
import React, { useEffect, useRef, useState } from 'react'

/**
 * A box whose contents load only once it comes within `margin` of the screen, then stay: for
 * something heavy far down a page, like Google's map, so it doesn't compete with what's on the
 * first screen. Until then the box is empty but keeps its size (give it one with `className`), so
 * nothing moves when the contents arrive. Without JavaScript, a <noscript> copy of the contents
 * shows at once. A hidden box (display: none) never comes near the screen, so what it holds never
 * loads. Its other props, like data attributes, go on the box.
 */
export function NearScreen({
  children,
  margin = '300px',
  ...box
}: React.HTMLAttributes<HTMLDivElement> & {
  children: React.ReactNode
  /** How near the screen, as IntersectionObserver's rootMargin */
  margin?: string
}) {
  const ref = useRef<HTMLDivElement>(null)
  const [near, setNear] = useState(false)

  useEffect(() => {
    const element = ref.current
    if (near || !element) return
    // Every browser the site supports has it (Next.js' defaults: Safari 16.4 and up, and so on)
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setNear(true)
          observer.disconnect()
        }
      },
      { rootMargin: margin },
    )
    observer.observe(element)
    return () => observer.disconnect()
  }, [near, margin])

  return (
    <div ref={ref} {...box}>
      {near ? children : <noscript>{children}</noscript>}
    </div>
  )
}
