import Link from '@/components/Link'
import React from 'react'

import { Button, type ButtonProps } from '@/components/ui/button'

import type { HomeLink } from '../types'

/**
 * A button that goes to a page on this site (/about#services) or another address (https://…,
 * mailto:, tel:), as the editors typed it in "Goes to"
 */
export const ButtonLink: React.FC<{
  link: HomeLink
  variant?: ButtonProps['variant']
  className?: string
}> = ({ link, variant, className }) => {
  const onSite = link.href.startsWith('/') || link.href.startsWith('#')
  return (
    <Button asChild className={className} variant={variant}>
      {onSite ? (
        <Link href={link.href}>{link.label}</Link>
      ) : (
        <a href={link.href} {...(link.href.startsWith('http') ? { rel: 'noopener' } : {})}>
          {link.label}
        </a>
      )}
    </Button>
  )
}
