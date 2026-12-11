'use client'
import Link from 'next/link'
import { usePathname } from 'next/navigation'
import React from 'react'

import { Logo } from '@/components/Logo/Logo'
import { SITE_NAME } from '@/utilities/siteName'
import { MobileMenu } from './MobileMenu'
import { HeaderNav } from './Nav'
import type { NavLink } from './navLinks'
import { useScrolled } from './useScrolled'

/**
 * The logo's height (its width follows): 58px on a phone, 78px (94 wide) at the top of a page on
 * a wide screen and 58px (70 wide) in the scrolled pill, as the design draws it.
 */
const LOGO_SIZE = 'h-[58px] lg:h-[78px] lg:group-data-[scrolled=true]/header:h-[58px]'

/**
 * The header, as the design's Homepage and "Desktop Scroll State" frames draw it. At the top of a
 * page it's see-through: white logo and links over a hero, navy anywhere else (globals.css,
 * .site-header). Once the page scrolls it stays where it is and becomes a frosted pill in the
 * middle, 646px wide, with the navy logo and links. One change, without sliding away and back, and
 * none at all for visitors who ask for less motion. On phones and tablets the links are behind
 * the ☰ button (MobileMenu).
 */
export const HeaderClient: React.FC<{ links: NavLink[] }> = ({ links }) => {
  const scrolled = useScrolled()
  const pathname = usePathname()

  return (
    <header
      className="site-header group/header sticky top-0 z-40 py-2 transition-colors duration-300 lg:flex lg:h-header lg:items-center lg:py-0"
      data-scrolled={scrolled ? 'true' : 'false'}
    >
      {/* At the top, the logo and links line up with the page's content (container) */}
      <div className="container w-full">
        {/* Scrolled on a wide screen, it narrows to the pill's 646px, less the pill's padding */}
        <div className="relative mx-auto flex h-16 max-w-full items-center justify-between gap-6 transition-[max-width,height] duration-300 ease-out lg:h-[4.875rem] lg:min-w-max lg:group-data-[scrolled=true]/header:h-[4.5rem] lg:group-data-[scrolled=true]/header:max-w-[calc(var(--spacing-pill)_-_2.5rem)]">
          {/* The frosted pill: Off White at 79%, blurring what scrolls under it. It reaches past
              the logo and links, so they stay where they are as it appears. */}
          <div
            aria-hidden
            className="absolute inset-y-0 -inset-x-3 -z-10 rounded-pill bg-off-white/79 opacity-0 shadow-[0_6px_24px_rgb(26_48_73/0.12)] backdrop-blur-md transition-opacity duration-300 group-data-[scrolled=true]/header:opacity-100 lg:-inset-x-5"
          />

          <Link
            aria-label={`${SITE_NAME} home`}
            className="relative grid shrink-0 [&>img]:col-start-1 [&>img]:row-start-1"
            href="/"
          >
            {/* Both logos, one over the other, so the change between them is a fade */}
            <Logo
              alt=""
              className={`${LOGO_SIZE} opacity-[calc(1_-_var(--header-white-logo))] transition-[opacity,height] duration-300`}
              loading="eager"
              priority="high"
              variant="navy"
            />
            <Logo
              alt=""
              className={`${LOGO_SIZE} opacity-[var(--header-white-logo)] transition-[opacity,height] duration-300`}
              loading="eager"
              priority="high"
              variant="white"
            />
          </Link>

          <HeaderNav
            className="hidden lg:block"
            linkClassName="inline-flex min-h-11 items-center text-nav"
            links={links}
            listClassName="flex items-center gap-5"
            pathname={pathname}
          />

          <MobileMenu links={links} pathname={pathname} />
        </div>
      </div>
    </header>
  )
}
