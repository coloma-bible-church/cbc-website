import config from '@payload-config'
import { getPayload } from 'payload'

import { checkPreviewsOnce } from '@/bulletins/preview/selfTest'

// Asked by the deploy's preflight (scripts/preflight.sh); never cache it
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/**
 * Whether this build can draw bulletin previews here: it draws a small made-up page once per
 * server, and after that answers at once. Not part of /api/health: a site that can't draw
 * previews still works, showing the PDF icon, so App Service mustn't restart it for that.
 */
export async function GET(): Promise<Response> {
  try {
    const page = await checkPreviewsOnce()
    return Response.json({ status: 'ok', page }, { headers: noStore })
  } catch (err) {
    const payload = await getPayload({ config }).catch(() => undefined)
    payload?.logger.error({ err, msg: 'This build can’t draw bulletin previews' })
    return Response.json({ status: 'unavailable' }, { status: 503, headers: noStore })
  }
}
