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
 * The footer, on Light Gray as the design draws it: the navy logo, the Footer's links, the
 * address (to directions) and phone number (to call) from Site settings, a map that opens
 * directions, and "All Rights Reserved". Its columns follow its own width, not the window's.
 */
export const FooterContent: React.FC<FooterContentProps> = ({ links, address, phone, year }) => {
  const lines = addressLines(address)
  const directions = mapsUrl(address)
  const phoneText = phone?.trim()
  const tel = telHref(phoneText)

  return (
    <footer className="band-light-gray @container mt-auto bg-band text-footer text-band-foreground">
      <div className="container grid gap-10 py-section @3xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.4fr)] @5xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)_minmax(0,1fr)_minmax(0,1.4fr)]">
        <div className="@3xl:col-span-3 @5xl:col-span-1">
          <Link aria-label={`${SITE_NAME} home`} className="inline-block" href="/">
            <Logo alt="" className="h-[76px] @3xl:h-[87px]" variant="navy" />
          </Link>
        </div>

        {links.length > 0 && (
          <nav aria-label="Footer">
            <ul className="grid gap-2">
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

        {(lines.length > 0 || phoneText) && (
          <address className="grid content-start gap-4 not-italic">
            {lines.length > 0 && (
              <p>
                {directions ? (
                  <a className={linkClass} href={directions} {...NEW_TAB}>
                    <span>
                      {lines.map((line, i) => (
                        <React.Fragment key={line}>
                          {i > 0 && <br />}
                          {line}
                        </React.Fragment>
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
            className="group relative flex aspect-[16/9] min-h-32 items-center justify-center overflow-hidden bg-off-white text-navy outline-offset-4 @3xl:col-span-3 @5xl:col-span-1"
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
                Get directions <span className="sr-only">to {SITE_NAME} (opens in a new tab)</span>
              </span>
            </span>
          </a>
        )}
      </div>

      <div className="border-t border-navy/15">
        <p className="container py-6">
          © {year} {SITE_NAME}. All Rights Reserved.
        </p>
      </div>
    </footer>
  )
}
