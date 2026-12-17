import { HeaderClient } from './Component.client'
import { navLinks } from './navLinks'
import { scrollStateScript } from './scrollState'
import { getCachedGlobal } from '@/utilities/getGlobals'
import React from 'react'

export async function Header() {
  const headerData = await getCachedGlobal('header', 0)()

  return (
    <>
      <HeaderClient links={navLinks(headerData?.navItems)} />
      {/* Gives the header its scrolled look before the page is first painted (scrollState.ts) */}
      <script dangerouslySetInnerHTML={{ __html: scrollStateScript }} />
    </>
  )
}
