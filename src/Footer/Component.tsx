import { getCachedGlobal } from '@/utilities/getGlobals'
import React from 'react'

import { footerLinks, navLinks } from '@/Header/navLinks'
import { TIME_ZONE } from '@/sermons/services'
import { FooterContent } from './FooterContent'

const yearFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: TIME_ZONE })

/**
 * The footer's links are the Header's, after Home, read from the same cached copy as the header's
 * menu, so a save of the Header changes both at once (revalidateHeader). The Footer global's own
 * links are no longer read.
 */
export async function Footer() {
  const [header, settings] = await Promise.all([
    getCachedGlobal('header', 0)(),
    getCachedGlobal('site-settings', 0)(),
  ])

  return (
    <FooterContent
      address={settings?.address}
      links={footerLinks(navLinks(header?.navItems))}
      phone={settings?.phone}
      year={Number(yearFormat.format(new Date()))}
    />
  )
}
