import type { CollectionConfig } from 'payload'

import { authenticated } from '../../access/authenticated'
import { getServerSideURL } from '../../utilities/getURL'

export const Users: CollectionConfig = {
  slug: 'users',
  access: {
    admin: authenticated,
    create: authenticated,
    delete: authenticated,
    read: authenticated,
    update: authenticated,
  },
  admin: {
    defaultColumns: ['name', 'email'],
    useAsTitle: 'name',
  },
  auth: {
    // Lock an account for 15 minutes after 5 wrong passwords
    maxLoginAttempts: 5,
    lockTime: 15 * 60 * 1000,
    cookies: {
      sameSite: 'Lax',
      secure: getServerSideURL().startsWith('https://'),
    },
    forgotPassword: {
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
    },
  ],
  timestamps: true,
}
