import type { Access } from 'payload'

import type { User } from '@/payload-types'

// Every account is given one of these roles, but an admin can take them all away, and an account
// left with none can still sign in
export const isEditorOrAdmin = (user: Partial<Pick<User, 'roles'>> | null | undefined): boolean =>
  Boolean(user?.roles?.some((role) => role === 'admin' || role === 'editor'))

export const editorsAndAdmins: Access = ({ req: { user } }) => isEditorOrAdmin(user)
