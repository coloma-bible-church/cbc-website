import React from 'react'

import { MAP_EMBED_URL, MAP_TITLE } from '@/Footer/FooterContent'
import { Section } from '@/components/Section'
import { SITE_NAME } from '@/utilities/siteName'

import type { ContactContent } from '../types'

const NEW_TAB = { rel: 'noopener noreferrer', target: '_blank' } as const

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
 * A contact form, if the church wants one, would be another Section after this one.
 */
export const ContactDetails: React.FC<{
  intro: ContactContent['intro']
  note: ContactContent['note']
  facts: ContactContent['facts']
}> = ({ intro, note, facts }) => {
  const { addressLines, directionsUrl, phone, telHref, email, services } = facts
  const hasAddress = addressLines.length > 0

  return (
    <Section aria-label="How to reach us" band="off-white" className="scroll-mt-20" id="contact">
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
                <a className={`${linkClass} mt-2`} href={directionsUrl} {...NEW_TAB}>
                  Get directions{' '}
                  <span className="sr-only">to {SITE_NAME} (opens in a new tab)</span>
                </a>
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
                {services.map(({ name, day, time }, index) => (
                  <li key={`${name}-${index}`}>
                    <span className="block font-semibold">{name}</span>
                    <span className="block text-body-sm">
                      {[day, time].filter(Boolean).join(', ')}
                    </span>
                  </li>
                ))}
              </ul>
            </Fact>
          )}
        </dl>

        {directionsUrl && (
          <iframe
            allowFullScreen
            className="block aspect-[4/3] w-full border-0 bg-white lg:aspect-auto lg:min-h-[28rem] lg:h-full"
            // The footer leaves out its own map on a page with this one (globals.css)
            data-page-map
            loading="lazy"
            referrerPolicy="strict-origin-when-cross-origin"
            src={MAP_EMBED_URL}
            title={MAP_TITLE}
          />
        )}
      </div>
    </Section>
  )
}
