import { HeaderClient } from './Component.client'
import { navLinks } from './navLinks'
import { getCachedGlobal } from '@/utilities/getGlobals'
import React from 'react'

export async function Header() {
  const headerData = await getCachedGlobal('header', 1)()

  return <HeaderClient links={navLinks(headerData?.navItems)} />
}
