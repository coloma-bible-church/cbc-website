import Link from '@/components/Link'
import React from 'react'

import { ChurchMap, DirectionsLink, NEW_TAB } from '@/components/ChurchMap'
import { Logo } from '@/components/Logo/Logo'
import type { NavLink } from '@/Header/navLinks'
import { addressLines, type Address, mapsUrl, telHref } from '@/SiteSettings/format'
import { SITE_NAME } from '@/utilities/siteName'

export type FooterContentProps = {
  /** Home and the Header's links (footerLinks) */
  links: NavLink[]
  address?: Address | null
  phone?: string | null
  /** The year for "© 2026", on the church's calendar */
  year: number
}

const linkClass =
  'inline-flex min-h-6 items-center underline-offset-4 decoration-accent decoration-2 hover:underline'

/**
 * The footer, on Light Gray as the design draws it. On a phone: the navy logo with the links
 * (Home and the Header's) beside it, the phone number and address (from Site settings) under
 * them, the map, and "All Rights Reserved". From a footer 56rem wide, the logo with the links
 * under it on the left, the map on the right and the address and phone number right-aligned at
 * the map's bottom left, with the rights line centered under it all. The map is Google's embed
 * (ChurchMap, which loads it only as it nears the screen), with a "Get directions" link under it,
 * on the phone number's line. Its layout follows its own width, not the window's.
 */
export const FooterContent: React.FC<FooterContentProps> = ({ links, address, phone, year }) => {
  const lines = addressLines(address)
  const directions = mapsUrl(address)
  const phoneText = phone?.trim()
  const tel = telHref(phoneText)

  return (
    <footer className="band-light-gray @container mt-auto bg-band text-footer text-band-foreground">
      <div className="mx-auto max-w-[1440px] pt-11 pr-[max(1rem,13.2%)] pl-[max(1rem,15.27%)] @4xl:pr-[7.85%] @4xl:pl-[18.9%]">
        {/* footer-grid: on a page with its own map, the map's column closes up (globals.css) */}
        <div className="footer-grid grid gap-y-9 @4xl:grid-cols-[minmax(0,1fr)_15.5rem] @4xl:gap-x-[23px] @4xl:gap-y-0">
          {/* On a computer at least as tall as the map, and taller when the links need it (seven:
              Home and the Header's six), so the last never runs into the rights line under it */}
          <div className="grid grid-cols-[164px_minmax(0,1fr)] items-start @4xl:col-start-1 @4xl:row-start-1 @4xl:flex @4xl:min-h-59 @4xl:flex-col @4xl:items-start @4xl:gap-[22px]">
            <Link aria-label={`${SITE_NAME} home`} className="inline-block" href="/">
              <Logo alt="" className="h-[76px] @4xl:h-[87px]" variant="navy" />
            </Link>

            {links.length > 0 && (
              <nav aria-label="Footer" className="font-semibold leading-[1.5]">
                <ul>
                  {links.map(({ href, label, newTab }) => (
                    <li key={`${href} ${label}`}>
                      <Link className={linkClass} href={href} {...(newTab ? NEW_TAB : {})}>
                        {label}
                        {newTab && (
                          <>
                            {' '}
                            <span className="sr-only">(opens in a new tab)</span>
                          </>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            )}
          </div>

          {(lines.length > 0 || phoneText) && (
            // On a computer it shares the links' cell, at its bottom right, only as wide as its
            // words (justify-self-end), so it never lies over the last links and takes their clicks.
            // Its bottom is the row's, so the phone number shares a line with the map's Get
            // directions (on a page without the footer's map, the row ends with the links).
            <address className="flex flex-col-reverse gap-[5px] @4xl:flex-col font-heading font-semibold not-italic @4xl:col-start-1 @4xl:row-start-1 @4xl:items-end @4xl:self-end @4xl:justify-self-end @4xl:text-right">
              {lines.length > 0 && (
                <p>
                  {directions ? (
                    <a className={linkClass} href={directions} {...NEW_TAB}>
                      {/* A real comma, not a CSS one, so screen readers and copying get it too */}
                      {lines.join(', ')}{' '}
                      <span className="sr-only">(directions, opens in a new tab)</span>
                    </a>
                  ) : (
                    lines.join(', ')
                  )}
                </p>
              )}
              {phoneText && (
                <p>
                  {tel ? (
                    <a className={linkClass} href={tel}>
                      {phoneText}
                    </a>
                  ) : (
                    phoneText
                  )}
                </p>
              )}
            </address>
          )}

          {directions && (
            // The map and its link, which a page with its own map hides together (globals.css)
            <div className="footer-map -mt-5 @4xl:col-start-2 @4xl:row-start-1 @4xl:mt-0">
              <ChurchMap
                addressLines={lines}
                className="aspect-[281/268] w-full @4xl:aspect-auto @4xl:h-59 @4xl:w-62"
              />
              <DirectionsLink
                className={`${linkClass} mt-2 font-heading font-semibold`}
                href={directions}
              />
            </div>
          )}
        </div>
      </div>

      <p className="px-4 pt-8 pb-6 text-center font-light @4xl:pb-3 @4xl:pt-3">
        © {year} {SITE_NAME}. All Rights Reserved.
      </p>
    </footer>
  )
}
