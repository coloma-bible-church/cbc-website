import {
  APIError,
  type CollectionBeforeChangeHook,
  type CollectionBeforeDeleteHook,
  type Payload,
  type PayloadRequest,
} from 'payload'

import { isAdmin } from '@/access/admins'

const LAST_ADMIN = 'The website needs at least one admin. Make someone else an admin first.'

// The account made on /admin/create-first-user has nobody to give it a role, so it becomes an admin
export const firstUserIsAdmin: CollectionBeforeChangeHook = async ({ data, operation, req }) => {
  if (operation !== 'create') return data
  const { totalDocs } = await req.payload.count({ collection: 'users', req })
  return totalDocs === 0 ? { ...data, roles: ['admin'] } : data
}

const otherAdmins = async (req: PayloadRequest, id: number | string) => {
  const { totalDocs } = await req.payload.count({
    collection: 'users',
    where: { and: [{ roles: { in: ['admin'] } }, { id: { not_equals: id } }] },
    req,
  })
  return totalDocs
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
    (await otherAdmins(req, originalDoc.id)) === 0
  ) {
    throw new APIError(LAST_ADMIN, 400)
  }
  return data
}

export const keepAnAdminOnDelete: CollectionBeforeDeleteHook = async ({ id, req }) => {
  const user = await req.payload.findByID({ collection: 'users', id, depth: 0, req })
  if (isAdmin(user) && (await otherAdmins(req, id)) === 0) {
    throw new APIError(LAST_ADMIN, 400)
  }
}

/**
 * Accounts created before roles existed have none. While the site has no admin at all, make them
 * admins so the original owner keeps access. Once anyone is an admin, this does nothing.
 */
export async function promoteUsersWithoutRoles(payload: Payload) {
  try {
    const { docs } = await payload.find({ collection: 'users', depth: 0, pagination: false })
    if (docs.some((user) => isAdmin(user))) return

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
