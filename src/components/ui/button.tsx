'use client'

import { cn } from '@/utilities/ui'
import { Slot } from '@radix-ui/react-slot'
import { type VariantProps, cva } from 'class-variance-authority'
import * as React from 'react'

/**
 * The design's button: square corners, Poppins SemiBold 14, about 135 x 31. `default` is the
 * orange (accent) button with white text, on any band; `light` is white with navy text, for a
 * navy or orange band; `white` is the same white button for a light band, with a hairline for an
 * edge that darkens on hover (the sermon search's Clear and the pager's buttons), as white on
 * off-white has no edge of its own; `navy` is navy with white text, for the search buttons on a
 * light band. The focus outline is the site's own (globals.css), in the band's focus color.
 * An icon in it is 16px unless it has a size- class or is one of the site's own (components/Icons),
 * which come in the size the design draws them.
 */
const buttonVariants = cva(
  "inline-flex items-center justify-center gap-2 rounded-none font-heading font-semibold whitespace-nowrap transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([class*='size-']):not([data-slot=icon])]:size-4 [&_svg]:shrink-0 motion-reduce:transition-none",
  {
    variants: {
      variant: {
        default: 'bg-accent text-accent-foreground hover:bg-accent-hover',
        navy: 'bg-navy text-white hover:bg-navy/90',
        light: 'bg-white text-navy hover:bg-off-white',
        white: 'border border-navy/15 bg-white text-navy hover:border-navy/40',
        destructive: 'bg-destructive text-white hover:bg-destructive/90',
        outline: 'border-2 border-current bg-transparent hover:bg-navy/5',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-navy/5',
        link: 'text-primary underline-offset-4 hover:underline',
      },
      size: {
        clear: '',
        default: 'min-h-8 px-6 py-1.5 text-button has-[>svg]:px-4',
        sm: 'min-h-7 px-4 py-1 text-button has-[>svg]:px-3',
        lg: 'min-h-11 px-8 py-2.5 text-base has-[>svg]:px-6',
        icon: 'size-10',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
)

export interface ButtonProps
  extends React.ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  asChild?: boolean
}

const Button: React.FC<ButtonProps> = ({ asChild = false, className, size, variant, ...props }) => {
  const Comp = asChild ? Slot : 'button'

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  )
}

export { Button, buttonVariants }
