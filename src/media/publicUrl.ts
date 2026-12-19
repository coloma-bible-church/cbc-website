// Where pages load Media's pictures from: straight from the media storage account's `media`
// container, whose files anyone may read by their exact address (nobody can list them; main.bicep),
// so a picture costs the site's server nothing. Next.js' image optimizer resized each photo on the
// site's one processor core, 1.6 to 10 seconds a picture whenever its cache was empty, as after
// every deploy; Payload's own file route (src/media/fileCache.ts) passes each file through the site.
//
// MEDIA_PUBLIC_URL is the container's address (https://st<unique>.blob.core.windows.net/media),
// which main.bicep sets. Unset, as on a developer's computer, in the tests, or to switch this off,
// pages use the site's own address for each file, as before. It's read as pages are made, on the
// server only: never in the browser.
//
// Only for what pages show: og:image, the admin and anything another site links to keep the
// site's own addresses.
import type { Media } from '@/payload-types'
import { getMediaUrl } from '@/utilities/getMediaUrl'

// Payload's address for a Media file (relative, as the site sets no serverURL), with any query
const FILE_ROUTE = /^\/api\/media\/file\/([^/?#]+)(\?[^#]*)?$/

/** The media container's address, without a trailing slash; undefined when unset or not a URL */
export function mediaPublicBase(): string | undefined {
  const value = process.env.MEDIA_PUBLIC_URL?.trim().replace(/\/+$/, '')
  if (!value) return undefined
  try {
    const { protocol } = new URL(value)
    return protocol === 'https:' || protocol === 'http:' ? value : undefined
  } catch {
    return undefined
  }
}

/** Where the pictures come from, for a preconnect: undefined when they come from the site */
export function mediaPublicOrigin(): string | undefined {
  const base = mediaPublicBase()
  return base && new URL(base).origin
}

/**
 * A Media file's address on a page: Payload's /api/media/file/<name>, with the version
 * getMediaUrl gives it (?<updatedAt>, which Azure ignores and keeps browsers' copies apart), as
 * <MEDIA_PUBLIC_URL>/<name>?<updatedAt>. Unchanged when MEDIA_PUBLIC_URL is unset, and for any
 * other address. The name is already percent-encoded (Payload encodes it), as the blob's address
 * needs it.
 */
export function publicUrl(address: string): string {
  const base = mediaPublicBase()
  if (!base) return address
  const match = FILE_ROUTE.exec(address)
  if (!match) return address
  const [, name, query = ''] = match
  // A file in a folder of the container, which Payload names with ?prefix=: Media keeps none
  if (/[?&]prefix=/.test(query)) return address
  return `${base}/${name}${query}`
}

/** What of a Media item its picture's addresses are made from */
export type MediaFiles = Pick<Media, 'url' | 'updatedAt' | 'width' | 'sizes'>

/** The picture itself, as stored, at the address pages use: '' without one */
export function mediaSrc(resource: Pick<Media, 'url' | 'updatedAt'>): string {
  return resource.url ? publicUrl(getMediaUrl(resource.url, resource.updatedAt)) : ''
}

// The copies Payload makes of every picture (src/collections/Media.ts), which keep its shape. The
// square and og crops show only part of it, so they're never offered in its place.
const SAME_SHAPE = ['thumbnail', 'small', 'medium', 'w1200', 'large', 'w1600', 'xlarge'] as const

/**
 * A srcset of the copies Payload made of the picture (300, 600, 900, 1200, 1400, 1600 and 1920
 * pixels wide) and the picture itself, each at its real width, for the browser to pick from by the
 * sizes a page gives. Payload makes no copy wider than the picture, so a small picture has fewer;
 * one width is listed once. Empty when there's nothing to list. A photo stored before the 1200 and
 * 1600 copies existed lists the others until scripts/regenerate-media-copies.ts makes them.
 *
 * `minWidth` leaves out the copies narrower than it (never the picture itself): for a picture of
 * text, which comes out gray and soft drawn from a copy barely wider than its box, as the browser
 * picks the narrowest copy at least as wide as the box.
 */
export function mediaSrcSet(
  resource: MediaFiles,
  { minWidth = 0 }: { minWidth?: number } = {},
): string {
  const copies = SAME_SHAPE.map((name) => resource.sizes?.[name]).filter(
    (copy) => (copy?.width ?? 0) >= minWidth,
  )
  const widths = new Set<number>()
  return [...copies, resource]
    .flatMap((file) => {
      if (!file?.url || !file.width || widths.has(file.width)) return []
      widths.add(file.width)
      return [{ width: file.width, url: publicUrl(getMediaUrl(file.url, resource.updatedAt)) }]
    })
    .sort((a, b) => a.width - b.width)
    .map(({ url, width }) => `${url} ${width}w`)
    .join(', ')
}
