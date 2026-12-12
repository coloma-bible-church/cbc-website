import React from 'react'

import { cn } from '@/utilities/ui'

/**
 * The design's bulletin icon: a white page with a folded corner and a navy download arrow, in an
 * 80 x 80 box. Decorative: put the words next to it.
 */
export const BulletinIcon: React.FC<{ className?: string }> = ({ className }) => (
  <svg
    aria-hidden="true"
    className={cn('size-[4.125rem] shrink-0 lg:size-20', className)}
    focusable="false"
    viewBox="0 0 80 80"
    xmlns="http://www.w3.org/2000/svg"
  >
    <path d="M14 8h38l14 14v51H14z" fill="#ffffff" />
    <path d="M52 8v14h14z" fill="#c1c1c1" />
    <path d="M38.5 27h4v11H46l-5.5 11L35 38h3.5z" fill="#1a3049" />
    <path d="M24 49h3v5h27v-5h3v8H24z" fill="#1a3049" />
  </svg>
)
