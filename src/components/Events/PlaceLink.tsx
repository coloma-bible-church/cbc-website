import React from 'react'

import { NewTabLink } from '@/components/NewTabLink'

/**
 * An event's place as a link: directions in Google Maps, or the web address of an online meeting,
 * in a new tab. The Events pages' places and the notes under a service's time are both linked so.
 */
export const PlaceLink: React.FC<{
  children: React.ReactNode
  className: string
  href: string
  /** The link is to the online meeting itself, not to directions */
  web: boolean
}> = ({ children, className, href, web }) => (
  <NewTabLink className={className} href={href} what={web ? undefined : 'directions'}>
    {children}
  </NewTabLink>
)
