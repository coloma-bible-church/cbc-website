import type { Page, Post } from '@/payload-types'

/** A link field (src/fields/link.ts): to one of the site's pages or posts, or to an address */
export type LinkFields = {
  type?: 'custom' | 'reference' | null
  reference?: {
    relationTo: 'pages' | 'posts'
    value: Page | Post | string | number
  } | null
  url?: string | null
}

/**
 * Where a link field points: the page or post it names, or the address typed in. Nothing when it
 * names a page that isn't published, which the site can't show.
 */
export function linkHref({ type, reference, url }: LinkFields): string | null {
  if (type === 'reference') {
    if (typeof reference?.value !== 'object' || !reference.value.slug) return null
    // The home page is the site's front page, not /home
    if (reference.relationTo === 'pages' && reference.value.slug === 'home') return '/'
    const prefix = reference.relationTo !== 'pages' ? `/${reference.relationTo}` : ''
    return `${prefix}/${reference.value.slug}`
  }
  return url || null
}
