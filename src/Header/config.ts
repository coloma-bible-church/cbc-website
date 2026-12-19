import type { GlobalConfig } from 'payload'

import { editorsOf, hiddenUnlessReader } from '@/access/byRole'
import { rowLabel } from '@/components/RowLabel/config'
import { navLink } from '@/fields/siteLink'
import { DEFAULT_HEADER_LINKS, defaultNavItems } from './navLinks'
import { revalidateHeader } from './hooks/revalidateHeader'

export const Header: GlobalConfig = {
  slug: 'header',
  label: 'Header',
  admin: {
    hidden: hiddenUnlessReader('header'),
    description:
      'The site’s main links. They show in the menu at the top of every page, and in the footer at the bottom, after Home. The church’s logo is always at the top too, and goes to the home page. Saving changes the website at once.',
  },
  access: {
    read: () => true,
    update: editorsOf('header'),
  },
  fields: [
    {
      name: 'navItems',
      label: 'Menu links',
      labels: { singular: 'Link', plural: 'Links' },
      type: 'array',
      fields: [navLink()],
      defaultValue: defaultNavItems(DEFAULT_HEADER_LINKS),
      maxRows: 6,
      admin: {
        description:
          'In the order they appear: left to right in the menu, and top to bottom in the footer. Drag a link to move it. Keep the words short, so the menu fits on one line; on phones it’s behind the ☰ button.',
        initCollapsed: true,
        components: {
          RowLabel: rowLabel({ from: 'link.label', noun: 'Link', numbered: true }),
        },
      },
    },
  ],
  hooks: {
    afterChange: [revalidateHeader],
  },
}
