'use client'

import { usePathname } from 'next/navigation'
import React from 'react'

import { HeaderNav } from '@/Header/Nav'
import type { NavLink } from '@/Header/navLinks'

/**
 * The footer's links: the header's menu list (HeaderNav), named "Footer", so it marks the page the
 * visitor is on and says which links open in a new tab as the header does. In the footer's own
 * look: its text (Manrope) and an underline closer to the words.
 */
export const FooterNav: React.FC<{ links: NavLink[]; linkClassName: string }> = ({
  links,
  linkClassName,
}) => {
  const pathname = usePathname()
  return (
    <HeaderNav
      className="font-semibold leading-[1.5]"
      label="Footer"
      linkClassName={`font-sans ${linkClassName}`}
      links={links}
      pathname={pathname}
    />
  )
}
