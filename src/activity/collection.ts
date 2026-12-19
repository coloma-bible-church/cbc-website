import type { Access, CollectionConfig, Where } from 'payload'

import { hiddenUnlessReader } from '../access/byRole'
import { canRead, hasRole, isAdmin, type Slug, type WithRoles } from '../access/roles'
import { MENU_GROUPS } from '../utilities/adminMenu'
import { CLOCK_PATTERN } from '../utilities/clock'
import { ACTIONS, AUDIENCES } from './actions'
import { ACTIVITY_SLUG } from './record'

/** The kinds of item whose entries the account may read: those its roles read in the admin */
export const itemTypesFor = (user: WithRoles, itemTypes: string[]): string[] =>
  itemTypes.filter((slug) => canRead(user, slug as Slug))

/**
 * Admins read every entry. Anyone else with a role reads the entries about the site's content
 * that's theirs to read in the admin (a Sermons account, the sermons' entries), never those about
 * accounts or visitors' details. An account with no role reads none.
 */
export const activityReaders =
  (itemTypes: string[]): Access =>
  ({ req: { user } }) => {
    if (isAdmin(user)) return true
    const readable = itemTypesFor(user, itemTypes)
    if (!hasRole(user) || !readable.length) return false
    const theirs: Where = {
      and: [{ audience: { equals: 'editors' } }, { itemType: { in: readable } }],
    }
    return theirs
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
    read: activityReaders(itemTypes.map(({ value }) => value)),
    update: () => false,
  },
  defaultSort: '-createdAt',
  disableDuplicate: true,
  // Nobody edits an entry, so opening one needn't mark it as being edited
  lockDocuments: false,
  admin: {
    hidden: hiddenUnlessReader(ACTIVITY_SLUG),
    group: MENU_GROUPS.admin,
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
        date: { pickerAppearance: 'dayAndTime', displayFormat: `MMM d, yyyy, ${CLOCK_PATTERN}` },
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
        components: { Cell: '@/activity/ChangedFieldsCell#ChangedFieldsCell' },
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
