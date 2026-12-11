import { MapPinIcon } from 'lucide-react'
import Link from 'next/link'
import React from 'react'

import { Logo } from '@/components/Logo/Logo'
import type { NavLink } from '@/Header/navLinks'
import { addressLines, type Address, mapsUrl, telHref } from '@/SiteSettings/format'
import { SITE_NAME } from '@/utilities/siteName'

export type FooterContentProps = {
  links: NavLink[]
  address?: Address | null
  phone?: string | null
  /** The year for "© 2026", on the church's calendar */
  year: number
}

const NEW_TAB = { rel: 'noopener noreferrer', target: '_blank' } as const

const linkClass =
  'inline-flex min-h-6 items-center underline-offset-4 decoration-accent decoration-2 hover:underline'

/**
 * The footer, on Light Gray as the design draws it. On a phone: the navy logo with the Footer's
 * links beside it, the phone number and address (from Site settings) under them, the map, and
 * "All Rights Reserved". From a footer 56rem wide, the logo with the links under it on the left,
 * the map on the right and the address and phone number right-aligned at the map's bottom left,
 * with the rights line centered under it all. The map is a drawing that opens directions. Its
 * layout follows its own width, not the window's.
 */
export const FooterContent: React.FC<FooterContentProps> = ({ links, address, phone, year }) => {
  const lines = addressLines(address)
  const directions = mapsUrl(address)
  const phoneText = phone?.trim()
  const tel = telHref(phoneText)

  return (
    <footer className="band-light-gray @container mt-auto bg-band text-footer text-band-foreground">
      <div className="mx-auto max-w-[1440px] pt-11 pr-[max(1rem,13.2%)] pl-[max(1rem,15.27%)] @4xl:pr-[7.85%] @4xl:pl-[18.9%]">
        <div className="grid gap-y-9 @4xl:grid-cols-[minmax(0,1fr)_15.5rem] @4xl:gap-x-[23px] @4xl:gap-y-0">
          <div className="grid grid-cols-[164px_minmax(0,1fr)] items-start @4xl:col-start-1 @4xl:row-start-1 @4xl:flex @4xl:h-59 @4xl:flex-col @4xl:items-start @4xl:gap-[22px]">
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
            <address className="flex flex-col-reverse gap-[5px] @4xl:flex-col font-heading font-semibold not-italic @4xl:col-start-1 @4xl:row-start-1 @4xl:-mb-2 @4xl:items-end @4xl:self-end @4xl:text-right">
              {lines.length > 0 && (
                <p>
                  {directions ? (
                    <a className={linkClass} href={directions} {...NEW_TAB}>
                      <span>
                        {lines.map((line) => (
                          <span className="after:content-[',_'] last:after:content-none" key={line}>
                            {line}
                          </span>
                        ))}{' '}
                        <span className="sr-only">(directions, opens in a new tab)</span>
                      </span>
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
            <a
              className="group relative -mt-5 flex aspect-[281/268] w-full items-center justify-center overflow-hidden bg-off-white text-navy outline-offset-4 @4xl:col-start-2 @4xl:row-start-1 @4xl:mt-0 @4xl:aspect-auto @4xl:h-59 @4xl:w-62"
              href={directions}
              {...NEW_TAB}
            >
              {/* A drawing of streets, not a real map: the link opens the real one */}
              <span
                aria-hidden
                className="absolute inset-0 opacity-60 [background-image:linear-gradient(90deg,var(--color-light-gray)_2px,transparent_2px),linear-gradient(var(--color-light-gray)_2px,transparent_2px),linear-gradient(35deg,transparent_48%,var(--color-light-gray)_48%,var(--color-light-gray)_52%,transparent_52%)] [background-size:56px_56px,56px_56px,100%_100%]"
              />
              <span className="relative flex flex-col items-center gap-2 font-heading font-semibold">
                <MapPinIcon aria-hidden className="size-9 text-accent" strokeWidth={2} />
                <span className="underline-offset-4 decoration-2 decoration-accent group-hover:underline">
                  Get directions{' '}
                  <span className="sr-only">to {SITE_NAME} (opens in a new tab)</span>
                </span>
              </span>
            </a>
          )}
        </div>
      </div>

      <p className="px-4 pt-8 pb-6 text-center font-light @4xl:pb-3 @4xl:pt-3">
        © {year} {SITE_NAME}. All Rights Reserved.
      </p>
    </footer>
  )
}
