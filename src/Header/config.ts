import type { GlobalConfig } from 'payload'

import { link } from '@/fields/link'
import { DEFAULT_HEADER_LINKS, defaultNavItems } from './navLinks'
import { revalidateHeader } from './hooks/revalidateHeader'

export const Header: GlobalConfig = {
  slug: 'header',
  label: 'Header',
  admin: {
    description:
      'The menu at the top of every page. The church’s logo is always there too, and goes to the home page.',
  },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'navItems',
      label: 'Menu links',
      labels: { singular: 'Link', plural: 'Links' },
      type: 'array',
      fields: [
        link({
          appearances: false,
        }),
      ],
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
