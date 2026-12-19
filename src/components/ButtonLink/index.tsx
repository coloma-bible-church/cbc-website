import Link, { isOnSite } from '@/components/Link'
import React from 'react'

import { Button, type ButtonProps } from '@/components/ui/button'

import type { ButtonLinkData } from './toLink'

export type { ButtonLinkData }

/**
 * A button that goes to a page on this site (/about#services) or another address (https://…,
 * mailto:, tel:), as the editors typed it in "Goes to". Another address opens in the same tab, as
 * any link does, and learns only the site's address, not which page the visitor came from (the
 * site's Referrer-Policy, next.config.ts).
 */
export const ButtonLink: React.FC<{
  link: ButtonLinkData
  variant?: ButtonProps['variant']
  className?: string
}> = ({ link, variant, className }) => {
  return (
    <Button asChild className={className} variant={variant}>
      {isOnSite(link.href) ? (
        <Link href={link.href}>{link.label}</Link>
      ) : (
        <a href={link.href}>{link.label}</a>
      )}
    </Button>
  )
}
