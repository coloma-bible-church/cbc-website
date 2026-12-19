'use client'
import Link from '@/components/Link'
import { usePathname } from 'next/navigation'
import React, { useEffect, useRef, useState } from 'react'

import { Logo } from '@/components/Logo/Logo'
import { SITE_NAME } from '@/utilities/siteName'
import { MobileMenu } from './MobileMenu'
import { HeaderNav } from './Nav'
import type { NavLink } from './navLinks'
import { SCROLL_THRESHOLD } from './scrollState'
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
  const headerRef = useRef<HTMLElement>(null)
  // Nothing fades or shrinks until the page has loaded (globals.css), so a page reloaded halfway
  // down starts as the pill instead of animating into it
  const [animate, setAnimate] = useState(false)

  useEffect(() => {
    // The script after the header may have guessed from where the visitor left the page
    // (scrollState.ts); now the page knows where it is
    headerRef.current?.setAttribute(
      'data-scrolled',
      window.scrollY > SCROLL_THRESHOLD ? 'true' : 'false',
    )
    let frame = 0
    const start = () => {
      frame = requestAnimationFrame(() => setAnimate(true))
    }
    if (document.readyState === 'complete') start()
    else window.addEventListener('load', start, { once: true })
    return () => {
      window.removeEventListener('load', start)
      cancelAnimationFrame(frame)
    }
  }, [])

  return (
    // On a wide screen the 78px row sits 34px down, at the foot of the header's 112px, and the 72px
    // pill 38px down, as the design draws them. The padding moves with the row's height. (The
    // header is the group, so it reads its own data-scrolled rather than group-data.)
    <header
      className="site-header group/header sticky top-0 z-40 py-2 transition-[color,padding] duration-300 lg:flex lg:h-header lg:items-start lg:pt-[2.125rem] lg:pb-0 lg:data-[scrolled=true]:pt-[2.375rem]"
      data-animate={animate ? 'true' : undefined}
      data-scrolled={scrolled ? 'true' : 'false'}
      ref={headerRef}
      // The script after the header sets data-scrolled before React starts (scrollState.ts)
      suppressHydrationWarning
    >
      {/* On phones and tablets, once the page scrolls: a frosted bar across the whole width, flush
          with the top, so nothing shows above or beside it. Wide screens have the pill instead. */}
      <div
        aria-hidden
        className="absolute inset-0 -z-10 bg-pill opacity-0 shadow-pill backdrop-blur-pill transition-opacity duration-300 group-data-[scrolled=true]/header:opacity-100 lg:hidden"
      />

      {/* The logo and links line up with the page's content (container) on a phone */}
      <div className="container w-full">
        <div className="relative mx-auto flex h-16 max-w-full items-center justify-between gap-6 transition-[height] duration-300 ease-out lg:h-[4.875rem] lg:justify-center lg:group-data-[scrolled=true]/header:h-[4.5rem]">
          {/* On wide screens, the frosted pill, 646px wide and centered. Its color and opacity,
              blur and shadow are --color-pill, --blur-pill and --shadow-pill in globals.css. Only its
              background changes; the logo and links stay where they are. */}
          <div
            aria-hidden
            className="absolute inset-y-0 left-1/2 -z-10 hidden w-pill max-w-full -translate-x-1/2 rounded-pill bg-pill opacity-0 shadow-pill backdrop-blur-pill transition-opacity duration-300 group-data-[scrolled=true]/header:opacity-100 lg:block"
          />

          {/* The logo and links, centered together. The design puts them 10px left of center, and
              the logo in a fixed slot, right-aligned, so the links don't move as the logo shrinks. */}
          <div className="contents lg:mr-5 lg:flex lg:items-center">
            <Link
              aria-label={`${SITE_NAME} home`}
              className="relative grid shrink-0 [&>img]:col-start-1 [&>img]:row-start-1 lg:w-[7.3125rem] lg:justify-end lg:pr-[23px]"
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
              listClassName="flex items-center gap-[31px]"
              pathname={pathname}
            />
          </div>

          <MobileMenu links={links} pathname={pathname} />
        </div>
      </div>
    </header>
  )
}
