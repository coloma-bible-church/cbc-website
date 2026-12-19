import type { CollectionConfig, FieldAccess } from 'payload'

import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { DEFAULT_MESSAGE_RECIPIENT } from '../messages/email'
import { MAX_LENGTH } from '../messages/form'
import { MENU_GROUPS } from '../utilities/adminMenu'
import { CLOCK_PATTERN } from '../utilities/clock'

// What the visitor sent, kept as they sent it: staff read it, and only tick Replied
const sent: { access: { update: FieldAccess } } = { access: { update: () => false } }

/**
 * Messages visitors send with the Contact page's form (src/messages/endpoint.ts, the only way one
 * is added), each also emailed to the church. They hold visitors' personal details, so only those
 * whose roles look after them (Office, and admins) can see them, and nobody else can read, list or
 * add one through the API. Each is kept until someone deletes it.
 */
export const Messages: CollectionConfig<'messages'> = {
  slug: 'messages',
  labels: { singular: 'Message', plural: 'Messages' },
  access: {
    create: () => false,
    delete: editorsOf('messages'),
    read: editorsOf('messages'),
    update: editorsOf('messages'),
  },
  defaultSort: '-createdAt',
  disableDuplicate: true,
  admin: {
    hidden: hiddenUnlessReader('messages'),
    group: MENU_GROUPS.office,
    useAsTitle: 'name',
    defaultColumns: ['createdAt', 'name', 'email', 'replied', 'emailed'],
    listSearchableFields: ['name', 'email', 'message'],
    pagination: { defaultLimit: 25 },
    description:
      `Messages sent from the Contact page. Each is also emailed to ${DEFAULT_MESSAGE_RECIPIENT} ` +
      '(or the address an admin chose in Site settings). Tick Replied once someone has answered. ' +
      'Messages are kept until someone deletes them: delete old ones you no longer need.',
  },
  fields: [
    {
      name: 'createdAt',
      label: 'When',
      type: 'date',
      index: true,
      admin: {
        readOnly: true,
        position: 'sidebar',
        date: { pickerAppearance: 'dayAndTime', displayFormat: `MMM d, yyyy, ${CLOCK_PATTERN}` },
      },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'name',
          label: 'Name',
          type: 'text',
          required: true,
          maxLength: MAX_LENGTH.name,
          ...sent,
          admin: { width: '50%' },
        },
        {
          name: 'email',
          label: 'Email',
          type: 'email',
          required: true,
          ...sent,
          admin: {
            width: '50%',
            description: 'Reply to the visitor at this address.',
          },
        },
      ],
    },
    {
      name: 'phone',
      label: 'Phone',
      type: 'text',
      maxLength: MAX_LENGTH.phone,
      ...sent,
      admin: { condition: (data) => Boolean(data?.phone) },
    },
    {
      name: 'message',
      label: 'Message',
      type: 'textarea',
      required: true,
      maxLength: MAX_LENGTH.message,
      ...sent,
    },
    {
      name: 'replied',
      label: 'Replied',
      type: 'checkbox',
      defaultValue: false,
      admin: {
        position: 'sidebar',
        description: 'Tick this once someone has answered, so nobody answers twice.',
      },
    },
    {
      name: 'emailed',
      label: 'Emailed to the church',
      type: 'checkbox',
      defaultValue: false,
      ...sent,
      admin: {
        position: 'sidebar',
        description:
          'Ticked by the website once the email went out. If it isn’t, the email failed: ' +
          'nobody has seen this message yet except here.',
      },
    },
    {
      name: 'page',
      label: 'Sent from',
      type: 'text',
      ...sent,
      admin: { hidden: true },
    },
  ],
  timestamps: true,
}
