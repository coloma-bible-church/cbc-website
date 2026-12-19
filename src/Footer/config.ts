import type { GlobalConfig } from 'payload'

import { editorsOf } from '@/access/byRole'
import { navLink } from '@/fields/siteLink'
import { revalidateFooter } from './hooks/revalidateFooter'

/**
 * No longer shown in the admin or read by the site: the footer's links are the Header's, after Home
 * (src/Footer/Component.tsx), so the two can't drift apart. Its list stays, hidden, only until a
 * later release drops its tables (docs/OPERATIONS.md, "The menu and the footer"): the build before
 * this one still reads them while a deploy runs.
 */
export const Footer: GlobalConfig = {
  slug: 'footer',
  label: 'Footer',
  admin: {
    hidden: true,
    description:
      'No longer used: the links at the bottom of every page are the Header’s, after Home. Change them in Header.',
  },
  access: {
    read: () => true,
    update: editorsOf('footer'),
  },
  fields: [
    {
      name: 'navItems',
      label: 'Footer links (no longer used)',
      type: 'array',
      fields: [navLink()],
      admin: { hidden: true },
    },
  ],
  hooks: {
    afterChange: [revalidateFooter],
  },
}
