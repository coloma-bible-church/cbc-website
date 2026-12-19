import React from 'react'

import { cn } from '@/utilities/ui'
import { SITE_NAME } from '@/utilities/siteName'
import { NearScreen } from './NearScreen'

/**
 * Google Maps' own keyless embed of the church. It's pinned to where the church is today and
 * doesn't follow Site settings' address, so if the church moves it must be made again: in Google
 * Maps open the church, then Share > Embed a map > Copy HTML, and paste the iframe's src here. The
 * site's Content-Security-Policy (next.config.ts) lets pages frame www.google.com.
 */
export const MAP_EMBED_URL =
  'https://www.google.com/maps/embed?pb=!1m18!1m12!1m3!1d2955.9736407669598!2d-86.3085377!3d42.1936311!2m3!1f0!2f0!3f0!3m2!1i1024!2i768!4f13.1!3m3!1m2!1s0x8810b5970ac611ad%3A0xe2a81d78c197b19a!2sColoma%20Bible%20Church!5e0!3m2!1sen!2sus!4v1797035603557!5m2!1sen!2sus'

/** What a link that opens in a new tab carries. Its words say so too, for screen readers. */
export const NEW_TAB = { rel: 'noopener noreferrer', target: '_blank' } as const

/** "Map of Coloma Bible Church, 211 Wilson St, Coloma, MI 49038": the map's name, from Site settings */
export const mapTitle = (addressLines: string[]) =>
  [`Map of ${SITE_NAME}`, ...addressLines].join(', ')

/**
 * The church on Google's map, for the footer and the Contact page: one box, which `className`
 * sizes, that the map fills. On the band's color, the box keeps the map's place until it comes
 * within 300px of the screen, and only then does the map load (NearScreen), so a page's first
 * screen never waits for Google's half a megabyte. Without JavaScript the map is there at once, and
 * the browser loads it lazily. Other props, like the Contact page's data-page-map, go on the box.
 */
export function ChurchMap({
  addressLines,
  className,
  ...box
}: React.HTMLAttributes<HTMLDivElement> & {
  /** Site settings' address, as addressLines() gives it */
  addressLines: string[]
}) {
  return (
    <NearScreen className={cn('relative bg-band', className)} {...box}>
      <iframe
        allowFullScreen
        className="absolute inset-0 block size-full border-0"
        loading="lazy"
        referrerPolicy="strict-origin-when-cross-origin"
        src={MAP_EMBED_URL}
        title={mapTitle(addressLines)}
      />
    </NearScreen>
  )
}

/** "Get directions" to the church, in Google Maps in a new tab (mapsUrl), as under each map */
export const DirectionsLink: React.FC<{ className?: string; href: string }> = ({
  className,
  href,
}) => (
  <a className={className} href={href} {...NEW_TAB}>
    Get directions <span className="sr-only">to {SITE_NAME} (opens in a new tab)</span>
  </a>
)
