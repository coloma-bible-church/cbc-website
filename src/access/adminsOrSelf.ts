import type { Access } from 'payload'

import { isAdmin } from './admins'

// Admins can access every user; anyone else only their own account
export const adminsOrSelf: Access = ({ req: { user } }) => {
  if (isAdmin(user)) return true
  if (user) return { id: { equals: user.id } }
  return false
}
