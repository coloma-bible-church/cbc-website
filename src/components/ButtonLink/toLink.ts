// A button as an editor fills it in, and as ButtonLink draws it. No Payload and no React here, so
// the pages' defaults and data use it too.
import { curlyQuotes } from '@/utilities/typography'

/** A button as an editor fills it in (src/fields/siteLink.ts): its words, and where it goes */
export type SiteLinkValue = { label: string; url: string }

/** A button as ButtonLink draws it: the words on it, and the address it goes to */
export type ButtonLinkData = { label: string; href: string }

type TypedLink = { label?: string | null; url?: string | null } | null | undefined

/**
 * A button an editor filled in, as ButtonLink takes it, its words with curly quotes as everywhere on
 * the site; one half-written in a draft is left out
 */
export const toLink = (link: TypedLink): ButtonLinkData | null =>
  link?.label?.trim() && link.url?.trim()
    ? { label: curlyQuotes(link.label.trim()), href: link.url.trim() }
    : null

/** The buttons an editor filled in, in order; half-written ones in a draft are left out */
export const toLinks = (links: TypedLink[] | null | undefined): ButtonLinkData[] =>
  (links ?? []).flatMap((link) => toLink(link) ?? [])
