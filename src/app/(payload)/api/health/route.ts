import config from '@payload-config'
import { getPayload } from 'payload'

// Used by App Service's health check and the deploy smoke test; never cache it
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

export async function GET(): Promise<Response> {
  try {
    const payload = await getPayload({ config })
    // One tiny query proves Next.js, Payload and the database are all answering
    await payload.count({ collection: 'users' })
    return Response.json({ status: 'ok' }, { headers: noStore })
  } catch {
    return Response.json({ status: 'unavailable' }, { status: 503, headers: noStore })
  }
}
