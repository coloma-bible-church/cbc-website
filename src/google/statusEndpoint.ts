import { Forbidden, type Endpoint } from 'payload'

import { isEditorOrAdmin } from '@/access/editors'

import { getGoogleStatus } from './status'

/**
 * GET /api/google-status: whether the website can sign in to Google and read the bulletin Doc and
 * the calendar, with what to do when it can't (see GoogleStatus). For signed-in editors and
 * admins only. Checked at most every 3 minutes; never includes a token or the Doc's or calendar's
 * id.
 */
export const googleStatusEndpoint: Endpoint = {
  path: '/google-status',
  method: 'get',
  handler: async (req) => {
    if (!req.user) {
      return Response.json({ message: 'Sign in to see this.' }, { status: 401 })
    }
    if (!isEditorOrAdmin(req.user)) throw new Forbidden(req.t)
    return Response.json(await getGoogleStatus(), {
      headers: { 'Cache-Control': 'no-store' },
    })
  },
}
