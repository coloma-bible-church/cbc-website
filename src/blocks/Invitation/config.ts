import type { Block } from 'payload'

import { siteLink } from '@/fields/siteLink'

/** A navy band with a heading and one button, like the bottom of the About page */
export const Invitation: Block = {
  slug: 'invitation',
  interfaceName: 'InvitationBlock',
  labels: { singular: 'Invitation', plural: 'Invitations' },
  fields: [
    {
      name: 'heading',
      type: 'text',
      label: 'Heading',
      required: true,
      maxLength: 60,
    },
    siteLink({ name: 'button', label: 'Button' }),
  ],
}
