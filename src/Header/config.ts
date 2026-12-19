import type { GlobalConfig } from 'payload'

import { editorsOf, hiddenUnlessReader } from '@/access/byRole'
import { rowLabel } from '@/components/RowLabel/config'
import { navLink } from '@/fields/siteLink'
import { MENU_GROUPS } from '@/utilities/adminMenu'
import { DEFAULT_HEADER_LINKS, defaultNavItems } from './navLinks'
import { revalidateHeader } from './hooks/revalidateHeader'

/**
 * The site's main links, which the menu at the top of every page and the footer both show. Called
 * Menu links in the admin; its slug is still 'header'.
 */
export const Header: GlobalConfig = {
  slug: 'header',
  label: 'Menu links',
  admin: {
    hidden: hiddenUnlessReader('header'),
    group: MENU_GROUPS.website,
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
      // Not "Menu links" again under the page's own name
      label: 'Links',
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
