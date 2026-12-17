import type { CollectionConfig } from 'payload'

import { admins, adminsFieldLevel } from '../../access/admins'
import { adminsOrSelf } from '../../access/adminsOrSelf'
import { authenticated } from '../../access/authenticated'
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
    admin: authenticated,
    create: admins,
    delete: admins,
    // Editors can see who else edits the site
    read: authenticated,
    unlock: admins,
    update: adminsOrSelf,
  },
  admin: {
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
      name: 'roles',
      type: 'select',
      hasMany: true,
      options: [
        { label: 'Admin', value: 'admin' },
        { label: 'Editor', value: 'editor' },
      ],
      saveToJWT: true,
      // Only admins can give or take away roles; editors see theirs read-only
      access: {
        create: adminsFieldLevel,
        update: adminsFieldLevel,
      },
      admin: {
        description:
          'Editors manage the website’s pages, sermons, bulletins, hymns and media, its header, footer and settings, post to GroupMe and answer the Contact page’s messages. Admins can also manage accounts and choose where those messages are emailed.',
      },
    },
  ],
  timestamps: true,
}
