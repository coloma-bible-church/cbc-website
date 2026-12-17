import { getCachedGlobal } from '@/utilities/getGlobals'
import React from 'react'

import { navLinks } from '@/Header/navLinks'
import { TIME_ZONE } from '@/sermons/services'
import { FooterContent } from './FooterContent'

const yearFormat = new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: TIME_ZONE })

export async function Footer() {
  const [footer, settings] = await Promise.all([
    getCachedGlobal('footer', 0)(),
    getCachedGlobal('site-settings', 0)(),
  ])

  return (
    <FooterContent
      address={settings?.address}
      links={navLinks(footer?.navItems)}
      phone={settings?.phone}
      year={Number(yearFormat.format(new Date()))}
    />
  )
}
