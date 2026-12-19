import type { CollectionConfig } from 'payload'

import { hiddenUnlessReader, readersOf } from '../../access/byRole'
import { MESSAGE_LIMIT } from '../../groupme/announcement'
import { MENU_GROUPS } from '../../utilities/adminMenu'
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
    read: readersOf('groupme-posts'),
    update: () => false,
  },
  defaultSort: '-createdAt',
  endpoints: [postToGroupMeEndpoint],
  admin: {
    hidden: hiddenUnlessReader('groupme-posts'),
    group: MENU_GROUPS.office,
    useAsTitle: 'summary',
    defaultColumns: ['summary', 'outcome', 'postedBy', 'createdAt'],
    description:
      'Announcements posted to the church’s GroupMe group from here, and how each went. The ' +
      'website only posts: it never sees what anyone else writes in the group.',
    components: {
      // The description, and in the list the form, after the page's heading and before the search
      Description: '@/collections/GroupMePosts/PostToGroupMe#PostToGroupMe',
    },
  },
  fields: [
    {
      name: 'text',
      label: 'Announcement',
      type: 'textarea',
      required: true,
      maxLength: MESSAGE_LIMIT,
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
        // No clear answer from GroupMe, so it may be in the group: the editor was told to look
        { label: 'Maybe posted: check the group', value: 'unknown' },
      ],
      admin: { ...recorded, position: 'sidebar' },
    },
    {
      name: 'statusCode',
      label: 'GroupMe’s answer',
      type: 'number',
      admin: {
        ...recorded,
        condition: (data) => typeof data?.statusCode === 'number',
        description: 'The HTTP status GroupMe answered with, when it wasn’t a yes',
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
