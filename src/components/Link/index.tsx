import NextLink from 'next/link'
import React from 'react'

export type LinkProps = React.ComponentProps<typeof NextLink>

/**
 * The site's links: next/link, which moves between pages without reloading the whole page, but
 * doesn't prefetch unless a link asks to (`prefetch`). Every link imports this, never next/link
 * (eslint.config.mjs turns that away).
 *
 * The deploy's build prerenders nothing, so every page is made for each request, and for such a
 * page Next.js' default prefetch fetches only where the page goes and its metadata, never the
 * page: a click still asks the server for the page, so it's no faster. Yet each prefetch is a
 * render on the server's one core, competing with visitors' pages: measured on 2026-12-19, a page
 * made 8 to 52 of them as it loaded or scrolled, many twice. Without them, a click makes one
 * request, as before, and loading a page makes none.
 *
 * No hooks, so server and client components alike can use it.
 */
export default function Link({ prefetch = false, ...props }: LinkProps) {
  return <NextLink prefetch={prefetch} {...props} />
}

/**
 * Whether an address is on this site, a page ("/about#services") or a part of this one
 * ("#beliefs"), so a link to it goes through Link. Anything else (https://…, mailto:, tel:,
 * webcal:, or //another.site) is another site's, for a plain <a>.
 */
export const isOnSite = (href: string) =>
  (href.startsWith('/') && !href.startsWith('//')) || href.startsWith('#')
