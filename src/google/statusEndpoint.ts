import { Forbidden, type Endpoint } from 'payload'

import { canEdit } from '@/access/roles'

import { getGoogleStatus } from './status'

/**
 * GET /api/google-status: whether the website can sign in to Google and read the bulletin Doc and
 * the calendar, and whether the pages show the church's weekly services as they should, with what
 * to do when it can't (see GoogleStatus). Only for those who see that above the bulletins: accounts
 * whose roles edit them (Office, and admins). Checked at most every 3 minutes; never includes a
 * token or the Doc's or calendar's id.
 */
export const googleStatusEndpoint: Endpoint = {
  path: '/google-status',
  method: 'get',
  handler: async (req) => {
    if (!req.user) {
      return Response.json({ message: 'Sign in to see this.' }, { status: 401 })
    }
    if (!canEdit(req.user, 'bulletins')) throw new Forbidden(req.t)
    return Response.json(await getGoogleStatus(), {
      headers: { 'Cache-Control': 'no-store' },
    })
  },
}
