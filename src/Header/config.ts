import type { GlobalConfig } from 'payload'

import { editorsOf, hiddenUnlessReader } from '@/access/byRole'
import { navLink } from '@/fields/siteLink'
import { DEFAULT_HEADER_LINKS, defaultNavItems } from './navLinks'
import { revalidateHeader } from './hooks/revalidateHeader'

export const Header: GlobalConfig = {
  slug: 'header',
  label: 'Header',
  admin: {
    hidden: hiddenUnlessReader('header'),
    description:
      'The menu at the top of every page. The church’s logo is always there too, and goes to the home page.',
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
          'In the order they appear, left to right. Drag a link to move it. On phones they’re in the menu behind the ☰ button. Keep the labels short: they share one line.',
        initCollapsed: true,
        components: {
          RowLabel: '@/Header/RowLabel#RowLabel',
        },
      },
    },
  ],
  hooks: {
    afterChange: [revalidateHeader],
  },
}
