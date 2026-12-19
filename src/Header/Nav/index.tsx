import Link from '@/components/Link'
import React from 'react'

import { NEW_TAB, NewTabNote } from '@/components/NewTabLink'
import { cn } from '@/utilities/ui'
import { isCurrentPage, type NavLink } from '../navLinks'

type Props = {
  links: NavLink[]
  /** The page the visitor is on, whose link is marked as the current page */
  pathname: string | null
  /** Which of the site's menus it is, for screen readers: "Main" (the header's) or "Footer" */
  label?: string
  className?: string
  listClassName?: string
  /** Added to the header's look (Poppins, underlined 8px below), and wins where they differ */
  linkClassName?: string
  /** Called as a link is followed, e.g. to close the phone menu */
  onNavigate?: () => void
}

/**
 * The menu's links, in the header on wide screens, in the phone menu and in the footer (FooterNav),
 * so all three mark the page the visitor is on, and say which links open in a new tab, the same way
 */
export const HeaderNav: React.FC<Props> = ({
  links,
  pathname,
  label = 'Main',
  className,
  listClassName,
  linkClassName,
  onNavigate,
}) => (
  <nav aria-label={label} className={className}>
    <ul className={listClassName}>
      {links.map(({ href, label: words, newTab }) => (
        <li key={`${href} ${words}`}>
          <Link
            aria-current={isCurrentPage(href, pathname) ? 'page' : undefined}
            className={cn(
              'font-heading font-semibold underline-offset-8 decoration-2 decoration-accent hover:underline aria-[current=page]:underline',
              linkClassName,
            )}
            href={href}
            onClick={onNavigate}
            {...(newTab ? NEW_TAB : {})}
          >
            {words}
            {newTab && <NewTabNote />}
          </Link>
        </li>
      ))}
    </ul>
  </nav>
)
