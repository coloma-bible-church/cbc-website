import type { Access, CollectionConfig } from 'payload'

import { isAdmin } from '../access/admins'
import { isEditorOrAdmin } from '../access/editors'
import { ACTIONS, AUDIENCES } from './actions'
import { ACTIVITY_SLUG } from './record'

/** Admins read every entry; editors only those about the site's content */
export const activityReaders: Access = ({ req: { user } }) => {
  if (isAdmin(user)) return true
  if (isEditorOrAdmin(user)) return { audience: { equals: 'editors' } }
  return false
}

// Only the log's hooks write entries, straight to the database
const recorded = { readOnly: true } as const

/**
 * The activity log: who changed what on the website, and when, and who signed in. Hooks added by
 * activityLog (./plugin.ts) write it; nobody can add, change or remove an entry, admins included.
 * Entries are kept for good: each is a few hundred bytes.
 */
export const activityCollection = (
  itemTypes: { label: string; value: string }[],
): CollectionConfig => ({
  slug: ACTIVITY_SLUG,
  labels: { singular: 'Activity entry', plural: 'Activity' },
  typescript: { interface: 'ActivityEntry' },
  access: {
    create: () => false,
    delete: () => false,
    read: activityReaders,
    update: () => false,
  },
  defaultSort: '-createdAt',
  disableDuplicate: true,
  // Nobody edits an entry, so opening one needn't mark it as being edited
  lockDocuments: false,
  admin: {
    useAsTitle: 'summary',
    // The account beside the name: anyone can give their account another person's name
    defaultColumns: ['createdAt', 'who', 'user', 'action', 'title', 'itemType', 'changedFields'],
    listSearchableFields: ['summary', 'who', 'title', 'email'],
    pagination: { defaultLimit: 50 },
    description:
      'Who changed what on the website, and when. Use Filters to see one person, one kind of ' +
      'item or one sort of change. It says which fields changed, never what was in them.',
  },
  fields: [
    {
      name: 'createdAt',
      label: 'When',
      type: 'date',
      index: true,
      admin: {
        ...recorded,
        date: { pickerAppearance: 'dayAndTime', displayFormat: 'MMM d, yyyy h:mm a' },
      },
    },
    {
      // The entry in one sentence, shown as its title
      name: 'summary',
      type: 'text',
      admin: { ...recorded, hidden: true },
    },
    {
      name: 'who',
      label: 'Who',
      type: 'text',
      admin: {
        ...recorded,
        description:
          'Their name and email at the time, so they stay when an account is renamed or ' +
          'removed. Anyone can give their account any name, but no two accounts share an email. ' +
          'A change nobody signed in made says what made it: a visitor, a script or scheduled ' +
          'publishing.',
      },
    },
    {
      name: 'user',
      label: 'Account',
      type: 'relationship',
      relationTo: 'users',
      index: true,
      maxDepth: 0,
      admin: { ...recorded, position: 'sidebar' },
    },
    {
      name: 'action',
      label: 'What',
      type: 'select',
      required: true,
      index: true,
      options: Object.entries(ACTIONS).map(([value, label]) => ({ value, label })),
      admin: recorded,
    },
    {
      name: 'title',
      label: 'Item',
      type: 'text',
      admin: { ...recorded, description: 'What it was called at the time' },
    },
    {
      name: 'itemType',
      label: 'Kind',
      type: 'select',
      index: true,
      options: itemTypes,
      admin: recorded,
    },
    {
      name: 'docId',
      label: 'Item id',
      type: 'text',
      index: true,
      admin: { ...recorded, position: 'sidebar' },
    },
    {
      name: 'itemLink',
      type: 'ui',
      admin: {
        position: 'sidebar',
        disableListColumn: true,
        components: { Field: '@/activity/ItemLink#ItemLink' },
      },
    },
    {
      name: 'changedFields',
      label: 'Changed fields',
      type: 'text',
      hasMany: true,
      admin: {
        ...recorded,
        description: 'The names of the fields that changed. What was in them isn’t kept.',
      },
    },
    {
      name: 'detail',
      label: 'Note',
      type: 'text',
      admin: { ...recorded, condition: (data) => Boolean(data?.detail) },
    },
    {
      name: 'email',
      label: 'Email typed',
      type: 'text',
      admin: {
        ...recorded,
        condition: (data) => Boolean(data?.email),
        description:
          'In full when it’s an account’s email. Otherwise mostly hidden, as someone may have ' +
          'typed their password in the email box.',
      },
    },
    {
      name: 'audience',
      label: 'Who can see it',
      type: 'select',
      required: true,
      index: true,
      options: AUDIENCES,
      admin: { ...recorded, position: 'sidebar' },
    },
  ],
  timestamps: true,
})
