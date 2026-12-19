import React from 'react'

/**
 * What a link that opens in a new tab carries: the new tab can't reach back into this one, and
 * isn't told which page it came from. Its words say so too (NewTabNote), for screen readers.
 */
export const NEW_TAB = { rel: 'noopener noreferrer', target: '_blank' } as const

/**
 * The end of a new-tab link's words, for screen readers only: " (opens in a new tab)", or with
 * what's at the other end first, " (PDF, opens in a new tab)". The space before it is outside the
 * hidden words, so the link's name keeps it however it's worked out. Every new-tab link ends with
 * it, so they all say it the same way.
 */
export const NewTabNote: React.FC<{
  /** What the link opens, when its own words don't say: "PDF", "YouTube", "directions" */
  what?: string
}> = ({ what }) => (
  <>
    {' '}
    <span className="sr-only">({what ? `${what}, ` : ''}opens in a new tab)</span>
  </>
)

/**
 * A link to another website or a file that opens in a new tab, and says so (NewTabNote). For a
 * link to a page on this site that an editor asked to open in a new tab, put NEW_TAB and the note
 * on the site's own Link instead.
 */
export const NewTabLink: React.FC<
  Omit<React.AnchorHTMLAttributes<HTMLAnchorElement>, 'rel' | 'target'> & {
    href: string
    what?: string
  }
> = ({ children, what, ...props }) => (
  <a {...props} {...NEW_TAB}>
    {children}
    <NewTabNote what={what} />
  </a>
)
