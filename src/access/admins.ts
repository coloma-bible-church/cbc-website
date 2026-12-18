import type { Access, FieldAccess } from 'payload'

import { isAdmin } from './roles'

export { isAdmin }

export const admins: Access = ({ req: { user } }) => isAdmin(user)

export const adminsFieldLevel: FieldAccess = ({ req: { user } }) => isAdmin(user)
