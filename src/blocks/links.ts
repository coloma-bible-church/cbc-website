import type { HomeLink } from '@/HomePage/types'

/** A button an editor filled in, as ButtonLink takes it; a half-written one in a draft is left out */
export const toLink = (
  link: { label?: string | null; url?: string | null } | null | undefined,
): HomeLink | null =>
  link?.label?.trim() && link.url?.trim()
    ? { label: link.label.trim(), href: link.url.trim() }
    : null
