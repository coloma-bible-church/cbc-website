import type { GlobalConfig } from 'payload'

import { link } from '@/fields/link'
import { DEFAULT_FOOTER_LINKS, defaultNavItems } from '@/Header/navLinks'
import { revalidateFooter } from './hooks/revalidateFooter'

export const Footer: GlobalConfig = {
  slug: 'footer',
  label: 'Footer',
  admin: {
    description:
      'The links at the bottom of every page. The address and phone number beside them come from Site settings.',
  },
  access: {
    read: () => true,
  },
  fields: [
    {
      name: 'navItems',
      label: 'Footer links',
      labels: { singular: 'Link', plural: 'Links' },
      type: 'array',
      fields: [
        link({
          appearances: false,
        }),
      ],
      defaultValue: defaultNavItems(DEFAULT_FOOTER_LINKS),
      maxRows: 6,
      admin: {
        description: 'In the order they appear, top to bottom. Drag a link to move it.',
        initCollapsed: true,
        components: {
          RowLabel: '@/Header/RowLabel#RowLabel',
        },
      },
    },
  ],
  hooks: {
    afterChange: [revalidateFooter],
  },
}
