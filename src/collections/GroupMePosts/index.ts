import type { CollectionConfig } from 'payload'

import { editorsAndAdmins } from '../../access/editors'
import { MAX_LENGTH } from '../../groupme/split'
import { postToGroupMeEndpoint } from './endpoints/post'

// Only the endpoint that posts writes these
const recorded = { readOnly: true } as const

/**
 * What editors have posted to the church's GroupMe group from the admin, and how it went. The
 * form above the list posts (through postToGroupMeEndpoint). Nothing from the group itself is
 * kept: the bot has no callback, so GroupMe never sends the website the group's messages.
 */
export const GroupMePosts: CollectionConfig<'groupme-posts'> = {
  slug: 'groupme-posts',
  labels: { singular: 'GroupMe post', plural: 'GroupMe posts' },
  typescript: { interface: 'GroupMePost' },
  // A record of what was posted, so nobody changes or removes it, admins included
  access: {
    create: () => false,
    delete: () => false,
    read: editorsAndAdmins,
    update: () => false,
  },
  defaultSort: '-createdAt',
  endpoints: [postToGroupMeEndpoint],
  admin: {
    useAsTitle: 'summary',
    defaultColumns: ['summary', 'outcome', 'messages', 'postedBy', 'createdAt'],
    description:
      'Announcements posted to the church’s GroupMe group from here, and how each went. The ' +
      'website only posts: it never sees what anyone else writes in the group.',
    components: {
      beforeList: ['@/collections/GroupMePosts/PostToGroupMe#PostToGroupMe'],
    },
  },
  fields: [
    {
      name: 'text',
      label: 'Announcement',
      type: 'textarea',
      required: true,
      maxLength: MAX_LENGTH,
      admin: recorded,
    },
    {
      name: 'summary',
      type: 'text',
      admin: { ...recorded, position: 'sidebar', description: 'Its first line, for lists' },
    },
    {
      name: 'outcome',
      type: 'select',
      required: true,
      index: true,
      options: [
        { label: 'Posting', value: 'sending' },
        { label: 'Posted', value: 'sent' },
        { label: 'Failed', value: 'failed' },
      ],
      admin: { ...recorded, position: 'sidebar' },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'messages',
          type: 'number',
          required: true,
          admin: { ...recorded, description: 'How many GroupMe messages it was split into' },
        },
        {
          name: 'messagesSent',
          label: 'Messages posted',
          type: 'number',
          admin: { ...recorded, description: 'How many of them GroupMe took, from the first' },
        },
      ],
    },
    {
      name: 'statusCode',
      label: 'GroupMe’s answer',
      type: 'number',
      admin: {
        ...recorded,
        condition: (data) => typeof data?.statusCode === 'number',
        description: 'The HTTP status GroupMe turned a message away with',
      },
    },
    {
      name: 'error',
      label: 'What went wrong',
      type: 'text',
      admin: { ...recorded, condition: (data) => Boolean(data?.error) },
    },
    {
      name: 'postedBy',
      type: 'relationship',
      relationTo: 'users',
      maxDepth: 1,
      admin: { ...recorded, position: 'sidebar' },
    },
  ],
  timestamps: true,
}
