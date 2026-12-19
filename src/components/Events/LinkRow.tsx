import Link, { isOnSite } from '@/components/Link'
import React from 'react'

import { cn } from '@/utilities/ui'

export type RowLink = {
  href: string
  label: string
}

/**
 * A label and its links, as on the events pages ("Browse by month:", "Subscribe to the calendar:"). The
 * links are one list beside the label, so when the line is too short for them all (on a phone)
 * they move under the label together rather than leaving the last one alone on a line, and then
 * wrap a whole link at a time.
 */
export const LinkRow: React.FC<{
  'aria-label'?: string
  /** A nav for links around the site, a div for links elsewhere */
  as?: 'div' | 'nav'
  className?: string
  label: string
  links: RowLink[]
}> = ({ as: Tag = 'div', className, label, links, ...props }) => (
  <Tag
    className={cn('flex flex-wrap items-baseline gap-x-6 gap-y-2 text-sm', className)}
    {...props}
  >
    <span className="font-semibold">{label}</span>
    <ul className="flex flex-wrap gap-x-6 gap-y-3">
      {links.map(({ href, label }) => {
        // The site's own pages through Next.js; another site's (Google, webcal:) as a plain link,
        // in the same tab, as ButtonLink's are
        const LinkTag = isOnSite(href) ? Link : 'a'
        return (
          <li key={href}>
            <LinkTag className="underline underline-offset-2 hover:no-underline" href={href}>
              {label}
            </LinkTag>
          </li>
        )
      })}
    </ul>
  </Tag>
)
