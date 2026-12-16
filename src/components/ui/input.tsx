import { cn } from '@/utilities/ui'
import * as React from 'react'

/**
 * A text field in the design's style: a thin navy outline with square-ish corners, on the band's
 * own background. The keyboard focus outline is the site's own (globals.css), as on every other
 * control, so nothing here sets an outline or a ring.
 */
const Input: React.FC<React.InputHTMLAttributes<HTMLInputElement>> = ({
  className,
  type,
  ...props
}) => {
  return (
    <input
      data-slot="input"
      className={cn(
        'file:text-foreground placeholder:text-muted-foreground selection:bg-primary selection:text-primary-foreground aria-invalid:border-destructive flex h-9 w-full min-w-0 rounded-[3px] border border-navy bg-transparent px-3 py-1 text-base text-navy file:inline-flex file:h-7 file:border-0 file:bg-transparent file:text-sm file:font-medium disabled:pointer-events-none disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
        className,
      )}
      type={type}
      {...props}
    />
  )
}

export { Input }
