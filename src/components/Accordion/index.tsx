import React from 'react'

import { cn } from '@/utilities/ui'

type AccordionProps = {
  /** The bar's words */
  title: React.ReactNode
  /** What opens under the bar: paragraphs, usually */
  children?: React.ReactNode
  /** Open when the page loads (closed by default) */
  defaultOpen?: boolean
  className?: string
}

/**
 * A navy bar that opens a white panel under it. Built on <details>, so it needs no JavaScript: the
 * keyboard works (Enter and Space on the bar), find-in-page opens the right one, and several can
 * be open at once. The plus becomes a minus while it's open.
 */
export const Accordion: React.FC<AccordionProps> = ({
  title,
  children,
  defaultOpen,
  className,
}) => (
  <details className={cn('group max-w-[39.5625rem]', className)} open={defaultOpen}>
    <summary className="flex min-h-[4.125rem] cursor-pointer list-none items-center gap-[2.125rem] bg-navy px-[1.125rem] py-3 text-lead font-medium text-white [&::-webkit-details-marker]:hidden">
      <svg
        aria-hidden="true"
        className="size-7 shrink-0"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        viewBox="0 0 28 28"
      >
        <path d="M0 14h28" />
        <path className="group-open:hidden" d="M14 0v28" />
      </svg>
      <span>{title}</span>
    </summary>
    <div className="space-y-4 bg-white p-6 text-body-sm text-navy [&>p]:leading-[1.6]">
      {children}
    </div>
  </details>
)
