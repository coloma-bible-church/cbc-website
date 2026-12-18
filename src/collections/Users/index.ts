import type { CollectionConfig } from 'payload'

import { admins, adminsFieldLevel } from '../../access/admins'
import { adminsOrSelf } from '../../access/adminsOrSelf'
import { currentRoles, hasRole, isAdmin, isCurrentRole, ROLE_OPTIONS } from '../../access/roles'
import { getServerSideURL } from '../../utilities/getURL'
import {
  defaultRoles,
  guardFirstUser,
  keepAnAdminOnChange,
  keepAnAdminOnDelete,
} from './hooks/roles'

export const Users: CollectionConfig = {
  slug: 'users',
  access: {
    // Everyone signed in, even with no role, to change their own name and password
    admin: ({ req: { user } }) => Boolean(user),
    create: admins,
    delete: admins,
    // Anyone with a role sees who's who (names in the activity log and on GroupMe posts); an
    // account with none, only itself
    read: ({ req: { user } }) => hasRole(user) || (user ? { id: { equals: user.id } } : false),
    unlock: admins,
    update: adminsOrSelf,
  },
  admin: {
    // Everyone reaches their own account from the button at the bottom of the menu
    hidden: ({ user }) => !isAdmin(user),
    defaultColumns: ['name', 'email', 'roles'],
    useAsTitle: 'name',
  },
  hooks: {
    beforeOperation: [guardFirstUser],
    beforeChange: [defaultRoles, keepAnAdminOnChange],
    beforeDelete: [keepAnAdminOnDelete],
  },
  auth: {
    // Lock an account for 15 minutes after 5 wrong passwords
    maxLoginAttempts: 5,
    lockTime: 15 * 60 * 1000,
    // Stay signed in for a week (in seconds), not Payload's 2 hours, so the Claude bot's account
    // needs signing in about weekly
    tokenExpiration: 7 * 24 * 60 * 60,
    cookies: {
      sameSite: 'Lax',
      secure: getServerSideURL().startsWith('https://'),
    },
    forgotPassword: {
      // At most one reset email per account every 15 minutes, so nobody can flood an inbox.
      // Requests in between quietly send nothing, with the same answer as for an unknown email.
      minRequestInterval: 15 * 60 * 1000,
      generateEmailSubject: () => 'Reset your Coloma Bible Church website password',
      generateEmailHTML: (args) => {
        const url = `${getServerSideURL()}/admin/reset/${args?.token}`
        return `<p>A password reset was requested for your website account.</p><p><a href="${url}">${url}</a></p><p>If this wasn't you, you can ignore this email.</p>`
      },
    },
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      // Lists of who changed what name people by it, and GroupMe announcements are signed with it
      required: true,
      hooks: {
        // On one line, as it's shown and signed, and spaces alone aren't a name
        beforeValidate: [
          ({ value }) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : value),
        ],
      },
      admin: {
        description:
          'Your name as the church knows you. GroupMe announcements you post end with it.',
      },
    },
    {
      // What the account may do, in any combination (src/access/roles.ts)
      name: 'roles',
      type: 'select',
      hasMany: true,
      options: ROLE_OPTIONS,
      // An old role isn't offered: accounts that had one show the roles it became
      filterOptions: ({ options }) =>
        options.filter((option) =>
          isCurrentRole(typeof option === 'string' ? option : option.value),
        ),
      saveToJWT: true,
      // Only admins can give or take away roles; everyone else sees theirs read-only
      access: {
        create: adminsFieldLevel,
        update: adminsFieldLevel,
      },
      hooks: {
        // An old role is saved, and shown, as the roles it became
        beforeValidate: [({ value }) => (Array.isArray(value) ? currentRoles(value) : value)],
        afterRead: [({ value }) => (Array.isArray(value) ? currentRoles(value) : value)],
      },
      admin: {
        components: {
          Description: '@/collections/Users/RolesDescription#RolesDescription',
        },
      },
    },
  ],
  timestamps: true,
}
