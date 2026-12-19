import type { Header } from '@/payload-types'

/** One link in the header's menu or the footer, as the site shows it */
export type NavLink = { href: string; label: string; newTab: boolean }

/**
 * The links an editor set in the Header, in their order. A link without its words or its address
 * is left out rather than shown broken.
 */
export function navLinks(items: Header['navItems']): NavLink[] {
  return (items ?? []).flatMap(({ link }) => {
    const href = link.url?.trim()
    const label = link.label?.trim()
    return href && label ? [{ href, label, newTab: Boolean(link.newTab) }] : []
  })
}

/** The page part of a link to this website: "/sermons/" and "/sermons?page=2#list" are "/sermons" */
export const pathOf = (href: string) => href.split(/[?#]/)[0].replace(/\/+$/, '') || '/'

/** Whether a link is to the page the visitor is on, or to a page within it (a sermon, say) */
export function isCurrentPage(href: string, pathname: string | null): boolean {
  if (!pathname || !href.startsWith('/')) return false
  const path = pathOf(href)
  if (path === '/') return pathname === '/'
  return pathname === path || pathname.startsWith(`${path}/`)
}

/** The footer's first link, before the menu's (the header has the logo for going home) */
export const HOME_LINK: NavLink = { href: '/', label: 'Home', newTab: false }

/**
 * The footer's links: the header's menu, in its order and with its words, after Home, so the site's
 * main links are changed in one place (the Header). A menu that already has a link to the home page
 * itself (not to a part of it, like /#welcome) keeps it where the editor put it, rather than the
 * footer showing Home twice.
 */
export function footerLinks(menu: NavLink[]): NavLink[] {
  const goesHome = ({ href }: NavLink) =>
    href.startsWith('/') && !href.includes('#') && pathOf(href) === '/'
  return menu.some(goesHome) ? menu : [HOME_LINK, ...menu]
}

/** The header's menu on a new site, until an editor changes it (Menu links, in the admin) */
export const DEFAULT_HEADER_LINKS: [label: string, url: string][] = [
  ['About Us', '/about'],
  ['Sermons', '/sermons'],
  ['Resources', '/resources'],
  ['Events', '/events'],
  ['Contact', '/contact'],
]

/** Default rows for the Header's links field */
export const defaultNavItems = (links: [label: string, url: string][]) =>
  links.map(([label, url]) => ({ link: { url, label, newTab: false } }))
