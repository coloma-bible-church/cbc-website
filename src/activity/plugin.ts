import type { CollectionConfig, Field, GlobalConfig, Plugin } from 'payload'
import { formatLabels } from 'payload/shared'

import type { Audience } from './actions'
import { activityCollection } from './collection'
import {
  type ItemType,
  logAccountOperation,
  logChange,
  logDelete,
  logFailedSignIn,
  logGlobalChange,
  logResetRequest,
  logSignIn,
  noteGlobalSave,
  noteOwnAccountDeleted,
  noteSave,
  notePending,
  noteSignIn,
} from './hooks'
import { attributeJobs } from './record'

type Logged = {
  /** Who may read its entries; editors unless it's about accounts or visitors' details */
  audience?: Audience
  /** Whether updates are recorded, not only creates and deletes */
  updates?: boolean
  /** Whether its edit view links to its history */
  historyLink?: boolean
  /** What its items are called, when its config only has translations */
  labels?: { singular: string; plural: string }
}

/**
 * The collections whose changes the activity log records: everything people edit. Left out are
 * the log itself, ones the site keeps up to date by itself (voiceprints, the search plugin's
 * results), Payload's own (preferences, document locks, jobs, migrations, key-value store), and
 * the old site's records, which only the import writes.
 */
const LOGGED: Record<string, Logged> = {
  pages: {},
  posts: {},
  media: {},
  categories: {},
  // Account changes and sign-ins are for admins only
  users: { audience: 'admins' },
  sermons: {},
  speakers: {},
  series: {},
  'sermon-audio': {},
  // Only admins change forms, but editors can read every form, its emails included
  forms: {},
  // Submissions hold visitors' details: only "a visitor submitted <form>" is recorded
  'form-submissions': { audience: 'admins' },
  redirects: {},
  // Only the posting endpoint updates a post, to record GroupMe's answer
  'groupme-posts': { updates: false },
  // The weekly snapshot adds one each Sunday, as "the Sunday bulletin snapshot"
  bulletins: {},
  hymns: {},
  // Messages from the Contact page hold visitors' details too: only "a visitor sent a message" is
  // recorded, and which fields staff changed (Replied)
  messages: { audience: 'admins' },
}

// Media folders, which Payload adds after the plugins have run, and only edits in a drawer
const FOLDERS: Logged = { historyLink: false, labels: { singular: 'Folder', plural: 'Folders' } }

/** The header, footer, site settings, and the home, About, Sermons, Resources and Contact pages */
const LOGGED_GLOBALS = [
  'header',
  'footer',
  'site-settings',
  'home-page',
  'about-page',
  'sermons-page',
  'resources-page',
  'contact-page',
]

const historyLink = (slug: string): Field[] => [
  {
    name: 'activityHistory',
    type: 'ui',
    admin: {
      position: 'sidebar',
      disableListColumn: true,
      components: { Field: '@/activity/HistoryLink#HistoryLink' },
    },
  },
  ...(slug === 'users'
    ? [
        {
          name: 'activityByPerson',
          type: 'ui',
          admin: {
            position: 'sidebar',
            disableListColumn: true,
            components: { Field: '@/activity/HistoryLink#ChangesByPerson' },
          },
        } satisfies Field,
      ]
    : []),
]

// Payload's own labels for a slug, in sentence case ("Form submissions")
const sentence = (label: string) => label.charAt(0) + label.slice(1).toLowerCase()

function labelsOf(collection: CollectionConfig, options: Logged = {}) {
  const fallback = formatLabels(collection.slug)
  const { singular, plural } = collection.labels ?? {}
  return (
    options.labels ?? {
      singular: typeof singular === 'string' ? singular : sentence(fallback.singular),
      plural: typeof plural === 'string' ? plural : sentence(fallback.plural),
    }
  )
}

const globalLabel = ({ label, slug }: GlobalConfig) =>
  typeof label === 'string' ? label : sentence(formatLabels(slug).singular)

function withActivity(collection: CollectionConfig, options: Logged): CollectionConfig {
  const item: ItemType = {
    slug: collection.slug,
    kind: labelsOf(collection, options).singular,
    audience: options.audience ?? 'editors',
  }
  const hooks = collection.hooks ?? {}
  const auth = collection.slug === 'users'
  return {
    ...collection,
    fields: [
      ...collection.fields,
      ...(options.historyLink === false ? [] : historyLink(collection.slug)),
    ],
    hooks: {
      ...hooks,
      beforeOperation: [
        ...(hooks.beforeOperation ?? []),
        notePending,
        ...(auth ? [noteSignIn] : []),
      ],
      // Last, so they see the data as the collection's own hooks left it
      beforeChange: [...(hooks.beforeChange ?? []), noteSave],
      afterChange: [...(hooks.afterChange ?? []), logChange(item, options)],
      afterDelete: [...(hooks.afterDelete ?? []), logDelete(item)],
      ...(auth
        ? {
            // Last, once the collection's own hooks have let the delete go ahead
            beforeDelete: [...(hooks.beforeDelete ?? []), noteOwnAccountDeleted],
            afterLogin: [...(hooks.afterLogin ?? []), logSignIn(item)],
            afterError: [...(hooks.afterError ?? []), logFailedSignIn(item)],
            afterForgotPassword: [...(hooks.afterForgotPassword ?? []), logResetRequest(item)],
            afterOperation: [...(hooks.afterOperation ?? []), logAccountOperation(item)],
          }
        : {}),
    },
  }
}

function withGlobalActivity(global: GlobalConfig): GlobalConfig {
  const item: ItemType = { slug: global.slug, kind: null, audience: 'editors' }
  return {
    ...global,
    fields: [...global.fields, ...historyLink(global.slug)],
    hooks: {
      ...global.hooks,
      beforeOperation: [...(global.hooks?.beforeOperation ?? []), noteGlobalSave],
      afterChange: [...(global.hooks?.afterChange ?? []), logGlobalChange(item)],
    },
  }
}

/**
 * The activity log (see ./collection.ts): adds its collection, and hooks that record changes to
 * the collections and globals listed above, sign-ins included. Goes after every other plugin, so
 * it sees the collections they add.
 */
export const activityLog = (): Plugin => (incoming) => {
  const collections = incoming.collections ?? []
  const globals = incoming.globals ?? []
  const missing = [
    ...Object.keys(LOGGED).filter((slug) => !collections.some((c) => c.slug === slug)),
    ...LOGGED_GLOBALS.filter((slug) => !globals.some((g) => g.slug === slug)),
  ]
  if (missing.length) {
    // A renamed or removed collection would otherwise quietly stop being recorded
    throw new Error(`The activity log lists collections the site doesn't have: ${missing}`)
  }

  const itemTypes = [
    ...collections
      .filter(({ slug }) => LOGGED[slug])
      .map((collection) => ({ value: collection.slug, label: labelsOf(collection).plural })),
    { value: 'payload-folders', label: FOLDERS.labels!.plural },
    ...globals
      .filter(({ slug }) => LOGGED_GLOBALS.includes(slug))
      .map((global) => ({ value: global.slug, label: globalLabel(global) })),
  ]

  return {
    ...incoming,
    collections: [
      ...collections.map((collection) =>
        LOGGED[collection.slug] ? withActivity(collection, LOGGED[collection.slug]) : collection,
      ),
      activityCollection(itemTypes),
    ],
    globals: globals.map((global) =>
      LOGGED_GLOBALS.includes(global.slug) ? withGlobalActivity(global) : global,
    ),
    folders:
      incoming.folders === false
        ? false
        : {
            ...incoming.folders,
            collectionOverrides: [
              ...(incoming.folders?.collectionOverrides ?? []),
              ({ collection }) => withActivity(collection as CollectionConfig, FOLDERS),
            ],
          },
    onInit: async (payload) => {
      attributeJobs(payload)
      await incoming.onInit?.(payload)
    },
  }
}
