import type { Access, FieldAccess } from 'payload'

import type { User } from '@/payload-types'

export const isAdmin = (user: Partial<Pick<User, 'roles'>> | null | undefined): boolean =>
  Boolean(user?.roles?.includes('admin'))

export const admins: Access = ({ req: { user } }) => isAdmin(user)

export const adminsFieldLevel: FieldAccess = ({ req: { user } }) => isAdmin(user)
