import { cn } from '@/utilities/ui'
import React from 'react'

import { SITE_NAME } from '@/utilities/siteName'

export type LogoVariant = 'navy' | 'white'

/**
 * The church's logo, "CBC Logo Vector" in the Figma file, in navy (on light bands) or white (on
 * navy and over photos). The files are public/logo/cbc-logo-navy.svg and cbc-logo-white.svg; to
 * change the logo, replace them (design/figma/README.md says how) and, if its shape changed, the
 * width and height below, which are its SVG's viewBox. Keep the file names: the admin shows them
 * too (logoSrc). Browsers keep the files for a day (next.config.ts), so a returning visitor can
 * still see the old logo for a day after it's replaced, and once more on their next visit after
 * that, while the browser fetches the new one.
 */
export const LOGO_WIDTH = 807
export const LOGO_HEIGHT = 664

export const logoSrc = (variant: LogoVariant) => `/logo/cbc-logo-${variant}.svg`

interface Props {
  /** Empty when the logo sits in a link or beside text that already names the church */
  alt?: string
  className?: string
  loading?: 'lazy' | 'eager'
  priority?: 'auto' | 'high' | 'low'
  variant?: LogoVariant
}

export const Logo = ({
  alt = SITE_NAME,
  className,
  loading = 'lazy',
  priority = 'low',
  variant = 'navy',
}: Props) => (
  /* eslint-disable-next-line @next/next/no-img-element -- an SVG, which next/image doesn't resize */
  <img
    alt={alt}
    className={cn('h-10 w-auto', className)}
    // Which one it is, for Windows' high contrast mode, where a logo alone is drawn black or white
    // to show on the theme (globals.css)
    data-logo={variant}
    decoding="async"
    fetchPriority={priority}
    height={LOGO_HEIGHT}
    loading={loading}
    src={logoSrc(variant)}
    width={LOGO_WIDTH}
  />
)
