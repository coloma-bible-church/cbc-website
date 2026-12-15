import type { CollectionConfig, FieldAccess } from 'payload'

import { editorsAndAdmins } from '../access/editors'
import { DEFAULT_MESSAGE_RECIPIENT } from '../messages/email'
import { MAX_LENGTH } from '../messages/form'

// What the visitor sent, kept as they sent it: staff read it, and only tick Replied
const sent: { access: { update: FieldAccess } } = { access: { update: () => false } }

/**
 * Messages visitors send with the Contact page's form (src/messages/endpoint.ts, the only way one
 * is added), each also emailed to the church. They hold visitors' personal details, so only
 * editors and admins can see them, and nobody else can read, list or add one through the API. Each
 * is kept until someone deletes it.
 */
export const Messages: CollectionConfig<'messages'> = {
  slug: 'messages',
  labels: { singular: 'Message', plural: 'Messages' },
  access: {
    create: () => false,
    delete: editorsAndAdmins,
    read: editorsAndAdmins,
    update: editorsAndAdmins,
  },
  defaultSort: '-createdAt',
  disableDuplicate: true,
  admin: {
    useAsTitle: 'name',
    defaultColumns: ['createdAt', 'name', 'email', 'replied'],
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
        date: { pickerAppearance: 'dayAndTime', displayFormat: 'MMM d, yyyy h:mm a' },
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
            description: 'Replying to the email this message came in goes to this address.',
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
      admin: { position: 'sidebar', description: 'The page the message was sent from' },
    },
  ],
  timestamps: true,
}
