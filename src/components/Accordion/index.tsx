import React from 'react'

import { MinusIcon, PlusIcon } from '@/components/Icons'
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
    {/* From sm up, the words start 62px after the plus's left edge, as with the design's 28px plus
        and 34px gap. A phone has less room, so they sit closer. */}
    <summary className="flex min-h-[4.125rem] cursor-pointer list-none items-center gap-4 bg-navy px-3 py-3 sm:gap-[2.1875rem] sm:px-[1.125rem] text-lead font-medium text-white [&::-webkit-details-marker]:hidden">
      <PlusIcon className="group-open:hidden" />
      <MinusIcon className="hidden group-open:block" />
      <span>{title}</span>
    </summary>
    <div className="space-y-4 bg-white p-6 text-body-sm text-navy [&>p]:leading-[1.6]">
      {children}
    </div>
  </details>
)
