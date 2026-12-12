import type { Footer, Header } from '@/payload-types'
import { linkHref } from '@/utilities/linkHref'

/** One link in the header's menu or the footer, as the site shows it */
export type NavLink = { href: string; label: string; newTab: boolean }

/**
 * The links an editor set in the Header or Footer, in their order. A link without a label, or to
 * a page that isn't published, is left out rather than shown broken.
 */
export function navLinks(items: Header['navItems'] | Footer['navItems']): NavLink[] {
  return (items ?? []).flatMap(({ link }) => {
    const href = linkHref(link)
    const label = link.label?.trim()
    return href && label ? [{ href, label, newTab: Boolean(link.newTab) }] : []
  })
}

/** Whether a link is to the page the visitor is on, or to a page within it (a sermon, say) */
export function isCurrentPage(href: string, pathname: string | null): boolean {
  if (!pathname || !href.startsWith('/')) return false
  const path = href.split(/[?#]/)[0].replace(/\/+$/, '') || '/'
  if (path === '/') return pathname === '/'
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** The header's menu on a new site, until an editor changes it (Header → Menu links) */
export const DEFAULT_HEADER_LINKS: [label: string, url: string][] = [
  ['About Us', '/about'],
  ['Sermons', '/sermons'],
  ['Resources', '/resources'],
  ['Events', '/events'],
  ['Contact', '/contact'],
]

/** The footer's links on a new site, until an editor changes them (Footer → Footer links) */
export const DEFAULT_FOOTER_LINKS: [label: string, url: string][] = [
  ['Home', '/'],
  ['About Us', '/about'],
  ['Sermons', '/sermons'],
  ['Resources', '/resources'],
  ['Events Calendar', '/events'],
  ['Contact', '/contact'],
]

/** Default rows for a Header or Footer links field */
export const defaultNavItems = (links: [label: string, url: string][]) =>
  links.map(([label, url]) => ({ link: { type: 'custom' as const, url, label, newTab: false } }))
