import React from 'react'

import Link from '@/components/Link'

export type Breadcrumb = {
  href: string
  /** A short name for the page the step leads to: "Sermons", "Series", "2026" */
  label: string
}

/**
 * The way back up from an inner page, from the top: "Sermons / Series". A list, so a screen reader
 * says how many steps there are, with the slashes between them left unread. The page itself isn't
 * in the trail (its heading is right under it), so no step is marked as the current page.
 */
export const Breadcrumbs: React.FC<{ items: Breadcrumb[]; className?: string }> = ({
  items,
  className,
}) => (
  <nav aria-label="Breadcrumb" className={className}>
    <ol>
      {items.map(({ href, label }, index) => (
        // Inline, so the trail wraps like a sentence on a narrow screen
        <li className="inline" key={href}>
          {index > 0 && <span aria-hidden="true"> / </span>}
          <Link className="hover:underline" href={href}>
            {label}
          </Link>
        </li>
      ))}
    </ol>
  </nav>
)
