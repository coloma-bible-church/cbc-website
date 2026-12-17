import config from '@payload-config'
import { getPayload } from 'payload'

import { bulletinFileResponse } from '@/bulletins/file'
import { findBulletinFor } from '@/bulletins/find'
import { parseBulletinPdf } from '@/bulletins/paths'

const notFound = () =>
  new Response('Not found', {
    status: 404,
    headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' },
  })

// Payload's own answer's headers worth passing on: the rest are its CORS headers, which a PDF
// opened from the site doesn't need
const PASSED_ON = ['accept-ranges', 'content-length', 'content-range', 'etag', 'last-modified']

/**
 * A Sunday's bulletin as a PDF, at the site's own address for it: /bulletins/2026-12-13.pdf. The
 * file comes through Payload's own file route (/api/bulletins/file/<name>, which still works), so
 * the same access rules apply and the same storage serves it, ranges and ETags included. The
 * address stays the same when an editor replaces the PDF, so browsers check back after 5 minutes.
 */
export async function GET(
  request: Request,
  { params }: { params: Promise<{ file: string }> },
): Promise<Response> {
  const day = parseBulletinPdf((await params).file)
  if (!day) return notFound()

  // As a visitor may read it
  const bulletin = await findBulletinFor(await getPayload({ config }), day, {
    overrideAccess: false,
    select: { filename: true },
  })
  if (!bulletin?.filename) return notFound()

  const file = await bulletinFileResponse({ config, filename: bulletin.filename, request })
  if (file.status === 404) {
    await file.body?.cancel()
    return notFound()
  }
  // Refused or failed: as Payload answered
  if (!file.ok && file.status !== 304) return file

  const headers = new Headers()
  for (const name of PASSED_ON) {
    const value = file.headers.get(name)
    if (value) headers.set(name, value)
  }
  headers.set('Content-Type', 'application/pdf')
  // Opens in the browser; saved, it's named for the church and the day
  headers.set('Content-Disposition', `inline; filename="Coloma Bible Church bulletin ${day}.pdf"`)
  headers.set('Cache-Control', 'public, max-age=300')
  return new Response(file.body, { status: file.status, headers })
}

/** The same headers, without the file */
export async function HEAD(
  request: Request,
  context: { params: Promise<{ file: string }> },
): Promise<Response> {
  const response = await GET(request, context)
  await response.body?.cancel()
  return new Response(null, { status: response.status, headers: response.headers })
}
