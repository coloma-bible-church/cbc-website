import Link from '@/components/Link'
import React from 'react'

import { cn } from '@/utilities/ui'
import { isCurrentPage, type NavLink } from '../navLinks'

type Props = {
  links: NavLink[]
  /** The page the visitor is on, whose link is marked as the current page */
  pathname: string | null
  className?: string
  listClassName?: string
  linkClassName?: string
  /** Called as a link is followed, e.g. to close the phone menu */
  onNavigate?: () => void
}

/** The menu's links, in the header on wide screens and in the phone menu */
export const HeaderNav: React.FC<Props> = ({
  links,
  pathname,
  className,
  listClassName,
  linkClassName,
  onNavigate,
}) => (
  <nav aria-label="Main" className={className}>
    <ul className={listClassName}>
      {links.map(({ href, label, newTab }) => (
        <li key={`${href} ${label}`}>
          <Link
            aria-current={isCurrentPage(href, pathname) ? 'page' : undefined}
            className={cn(
              'font-heading font-semibold underline-offset-8 decoration-2 decoration-accent hover:underline aria-[current=page]:underline',
              linkClassName,
            )}
            href={href}
            onClick={onNavigate}
            {...(newTab ? { rel: 'noopener noreferrer', target: '_blank' } : {})}
          >
            {label}
            {newTab && (
              <>
                {' '}
                <span className="sr-only">(opens in a new tab)</span>
              </>
            )}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
)
