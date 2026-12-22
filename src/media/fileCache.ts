// How long browsers may keep Media's files: photos and the bulletins' previews, as Payload's file
// route serves them (/api/media/file/<name>, from Azure, or public/media without it).
//
// The site's pages give each file's address its item's last change (getMediaUrl:
// /api/media/file/photo.webp?2026-12-15T02%3A29%3A50.884Z; the admin's thumbnails do the same), so
// such an address always shows the same picture: a new file, or the same one changed, gets a new
// address. Browsers may keep those for a year without asking again, and so may Next.js' image
// optimizer, which reads them the same way. Payload's plain address for a file, without one, may
// show another picture tomorrow, so browsers check back after 5 minutes, as for a bulletin's PDF.
// Both are `public` because anyone may read Media (its read access): should some items ever be
// kept from visitors, Payload's own access check still runs first and its refusal gets no header,
// but what a signed-in editor is sent would then need `private`.
// The exception is a file about to be made again under its version (holdCaching, for the crops a
// moved focal point remakes after the save, src/media/focalPoint.ts): browsers check back every
// time until it's written.
// Bulletins' own files (/api/bulletins/file/…) and their PDF addresses keep their own headers.
import type { Endpoint, PayloadHandler } from 'payload'

/** For an address that carries the file's last change */
export const VERSIONED_CACHE = 'public, max-age=31536000, immutable'

/** For any other */
export const UNVERSIONED_CACHE = 'public, max-age=300'

/** For a file that's about to be made again: ask every time */
export const PENDING_CACHE = 'public, no-cache'

// Files about to be made again, with how many saves are waiting on each. In this process's memory,
// as the remaking is
const pending = new Map<string, number>()

/** Keeps browsers from holding on to these files until the function it returns is called */
export function holdCaching(filenames: string[]): () => void {
  for (const name of filenames) pending.set(name, (pending.get(name) ?? 0) + 1)
  return () => {
    for (const name of filenames) {
      const left = (pending.get(name) ?? 0) - 1
      if (left > 0) pending.set(name, left)
      else pending.delete(name)
    }
  }
}

// A time as Payload stores updatedAt: ISO 8601, in UTC
const VERSION = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z$/

/**
 * Whether an address's query is a file's version, as getMediaUrl writes it: the whole query, one
 * time ("?2026-12-15T02%3A29%3A50.884Z", which Next.js hands on as "?2026-…Z=", a name with an
 * empty value). Not checked against the file's own: an address with an old or made-up one shows
 * the file as it is now, under an address the site never links to.
 */
export function carriesVersion(search: string): boolean {
  const params = [...new URLSearchParams(search)]
  return params.length === 1 && params[0][1] === '' && VERSION.test(params[0][0])
}

// What a browser may keep: the file, or Payload's answer that the copy it has is still the file
const KEPT = new Set([200, 206, 304])

// The address of Payload's own file route, which this one goes in front of
const FILE_PATH = '/file/:filename'

const serveFile: PayloadHandler = async (req) => {
  const { endpoints } = req.payload.collections.media.config
  const own = (endpoints || []).find(
    (endpoint) =>
      endpoint.path === FILE_PATH && endpoint.method === 'get' && endpoint.handler !== serveFile,
  )
  if (!own) throw new Error('Payload’s file route for Media is missing')
  const response = await own.handler(req)
  // Refused, missing or failed: as Payload answered, for the browser to ask again
  if (!KEPT.has(response.status)) return response
  const headers = new Headers(response.headers)
  const filename = req.routeParams?.filename
  headers.set(
    'Cache-Control',
    typeof filename === 'string' && pending.has(filename)
      ? PENDING_CACHE
      : carriesVersion(req.search ?? '')
        ? VERSIONED_CACHE
        : UNVERSIONED_CACHE,
  )
  return new Response(response.body, {
    headers,
    status: response.status,
    statusText: response.statusText,
  })
}

/**
 * Media's file route: Payload's own (its access rules, the file from storage, its ranges and
 * ETags), with how long the file may be kept. Payload lists a collection's own endpoints before
 * its built-in ones, so this one answers.
 */
export const mediaFileEndpoint: Endpoint = { path: FILE_PATH, method: 'get', handler: serveFile }
