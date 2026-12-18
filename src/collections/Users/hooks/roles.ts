import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeOperationHook,
  type Payload,
  type PayloadRequest,
} from 'payload'

import { isAdmin } from '@/access/admins'
import type { User } from '@/payload-types'

const LAST_ADMIN = 'The website needs at least one admin. Make someone else an admin first.'

/**
 * The very first account (made on /admin/create-first-user, with nobody to give it a role) is an
 * admin. Any other new account has the roles the admin picked, and with none can do nothing until
 * it's given one. Done here rather than with a field defaultValue, which Payload would also show
 * for accounts saved before roles existed.
 */
export const defaultRoles: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation !== 'create') return data
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  return totalDocs === 0 ? { ...data, roles: ['admin'] } : data
}

/**
 * Only /admin/create-first-user (Payload's first-register endpoint) makes accounts without a
 * signed-in admin, and that account becomes an admin. In production it's switched off unless the
 * ALLOW_FIRST_USER app setting is 'true', so a rebuilt or emptied site can't be claimed by whoever
 * finds it first. Scripts use the Local API and aren't affected.
 */
export const guardFirstUser: CollectionBeforeOperationHook = ({ args, operation, req }) => {
  if (
    operation === 'create' &&
    !req.user &&
    req.payloadAPI !== 'local' &&
    process.env.NODE_ENV === 'production' &&
    process.env.ALLOW_FIRST_USER !== 'true'
  ) {
    throw new APIError(
      'Creating the first account is switched off. Set ALLOW_FIRST_USER=true on the server while setting up the site.',
      403,
    )
  }
  return args
}

/**
 * Whether any admin would be left once this one is removed or demoted. A bulk request runs
 * these hooks for every account at once, so the request remembers which admins it is removing.
 */
const anotherAdminRemains = async (req: PayloadRequest, id: number | string) => {
  const leaving = ((req.context.adminsLeaving as (number | string)[] | undefined) ??= [])
  leaving.push(id)
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    where: { and: [{ roles: { in: ['admin'] } }, { id: { not_in: [...leaving] } }] },
    req,
  })
  return totalDocs > 0
}

// Nobody could manage users if the last admin stopped being one
export const keepAnAdminOnChange: CollectionBeforeChangeHook = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (
    operation === 'update' &&
    data.roles !== undefined &&
    isAdmin(originalDoc) &&
    !isAdmin(data) &&
    !(await anotherAdminRemains(req, originalDoc.id))
  ) {
    throw new APIError(LAST_ADMIN, 400)
  }
  return data
}

export const keepAnAdminOnDelete: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const user = await req.payload.findByID({ collection: 'users', id, depth: 0, req })
  if (isAdmin(user) && !(await anotherAdminRemains(req, id))) {
    throw new APIError(LAST_ADMIN, 400)
  }
}

/**
 * Accounts created before roles existed have none stored. While the site has no admin at all,
 * make them admins so the original owner keeps access. Once anyone is an admin, this does nothing.
 */
export async function promoteUsersWithoutRoles(payload: Payload) {
  try {
    // Both read what's stored: the Local API's find would fill in defaults
    const admins = await payload.count({ collection: 'users', where: { roles: { in: ['admin'] } } })
    if (admins.totalDocs > 0) return

    const { docs } = await payload.db.find<User>({
      collection: 'users',
      limit: 0,
      pagination: false,
      where: {},
    })
    for (const user of docs.filter((user) => !user.roles?.length)) {
      await payload.update({
        collection: 'users',
        id: user.id,
        data: { roles: ['admin'] },
        depth: 0,
      })
      payload.logger.info(`Made ${user.email} an admin: the account predates user roles`)
    }
  } catch (err) {
    // Don't stop the site from starting over this
    payload.logger.error({ err, msg: 'Could not check for users without roles' })
  }
}
