import React from 'react'

import { ChurchMap, DirectionsLink } from '@/components/ChurchMap'
import { Section } from '@/components/Section'

import type { ContactContent } from '../types'

const linkClass =
  'inline-flex min-h-6 items-center font-semibold underline decoration-accent decoration-2 underline-offset-4 hover:decoration-4'

/** One fact: a small heading and what it says */
const Fact: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div>
    <dt className="font-heading text-lead leading-normal font-semibold text-band-heading">
      {label}
    </dt>
    <dd className="mt-1 text-body leading-normal font-medium">{children}</dd>
  </div>
)

/**
 * The words, then the facts beside the map (under it on a phone). The facts are Site settings'.
 * The form for sending a message is the next Section (./ContactForm).
 */
export const ContactDetails: React.FC<{
  intro: ContactContent['intro']
  note: ContactContent['note']
  facts: ContactContent['facts']
}> = ({ intro, note, facts }) => {
  const { addressLines, directionsUrl, phone, telHref, email, services } = facts
  const hasAddress = addressLines.length > 0

  return (
    <Section aria-label="How to reach us" band="off-white" id="contact">
      {(intro.length > 0 || note.length > 0) && (
        <div className="mb-10 max-w-[42.25rem] lg:mb-14">
          {intro.map((text, index) => (
            <p className="mb-4 text-lead leading-[1.4] font-medium last:mb-0" key={index}>
              {text}
            </p>
          ))}
          {note.length > 0 && (
            <div
              className="mt-6 border-l-4 border-accent bg-white/60 py-4 pr-4 pl-5"
              data-testid="contact-note"
            >
              {note.map((text, index) => (
                <p className="mb-3 text-body-sm font-semibold last:mb-0" key={index}>
                  {text}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      <div className="grid gap-10 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-16">
        <dl className="grid content-start gap-7">
          {hasAddress && (
            <Fact label="Visit us">
              <address className="not-italic">
                {addressLines.map((line) => (
                  <span className="block" key={line}>
                    {line}
                  </span>
                ))}
              </address>
              {directionsUrl && (
                <DirectionsLink className={`${linkClass} mt-2`} href={directionsUrl} />
              )}
            </Fact>
          )}
          {phone && (
            <Fact label="Call us">
              {telHref ? (
                <a className={linkClass} href={telHref}>
                  {phone}
                </a>
              ) : (
                phone
              )}
            </Fact>
          )}
          {email && (
            <Fact label="Email us">
              <a className={`${linkClass} break-all`} href={`mailto:${email}`}>
                {email}
              </a>
            </Fact>
          )}
          {services.length > 0 && (
            <Fact label="Join us">
              <ul className="grid gap-3">
                {services.map(({ name, when }, index) => (
                  <li key={`${name}-${index}`}>
                    <span className="block font-semibold">{name}</span>
                    <span className="block text-body-sm">{when}</span>
                  </li>
                ))}
              </ul>
            </Fact>
          )}
        </dl>

        {directionsUrl && (
          <ChurchMap
            addressLines={addressLines}
            // From lg, as tall as the facts beside it and at least 28rem, unless that's more than
            // fits below the header (ChurchMap)
            className="aspect-[4/3] w-full lg:aspect-auto lg:min-h-[min(28rem,var(--below-header-height))] lg:h-full"
            // The footer leaves out its own map on a page with this one (globals.css)
            data-page-map
          />
        )}
      </div>
    </Section>
  )
}
