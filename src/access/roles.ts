import type { CollectionSlug, GlobalSlug } from 'payload'

/**
 * Who can do what in the admin: the one place that says what each role allows. An account has any
 * combination of roles and may do what any of them allows. With none, it can sign in and change
 * its own name and password, and nothing else. The collections' and globals' access, the admin's
 * menu and dashboard, and the endpoints all ask this file (through ./byRole.ts), so a role is
 * changed here and nowhere else. It holds no server code, so the admin's own components use it too.
 *
 * Adding a role: add it at the end of ROLES, make a migration (src/migrations/README.md), which
 * should only add the option to `enum_users_roles`, and add it to tests/int/roles.int.spec.ts.
 * Removing or renaming one takes two releases: first code that treats it as the roles it becomes,
 * with a migration that gives its accounts those, then a migration that drops the option. A new
 * collection or global needs a rule from ./byRole.ts for every operation, and a role that reads it.
 */

/** A collection's or global's slug */
export type Slug = CollectionSlug | GlobalSlug

type RoleConfig = {
  /** Its name in the role picker */
  label: string
  /** What it's for, under the role picker */
  description: string
  /** Everything, accounts included */
  everything?: true
  /** What it adds, changes, deletes and publishes. The admin's menu and dashboard show these. */
  edits?: readonly Slug[]
  /** What it may add, but not change or delete, from another item's form */
  adds?: readonly Slug[]
  /** What the admin's menu and dashboard show it read-only, drafts and earlier versions included */
  reads?: readonly Slug[]
}

/** The home, About, Sermons, Resources and Contact pages */
const PAGE_GLOBALS = [
  'home-page',
  'about-page',
  'sermons-page',
  'resources-page',
  'contact-page',
] as const satisfies GlobalSlug[]

const PAGES = [
  ...PAGE_GLOBALS,
  'pages',
  'media',
  // Media's folders
  'payload-folders',
  'header',
  'site-settings',
] as const satisfies Slug[]

const SERMONS = ['sermons', 'sermon-audio', 'speakers', 'series'] as const satisfies Slug[]

export const ROLES = {
  admin: {
    label: 'Admin',
    description:
      'Everything, including accounts, where Contact page messages are emailed, and who signed in.',
    everything: true,
  },
  pages: {
    label: 'Pages',
    description:
      'The home, About, Sermons, Resources and Contact pages, other pages, photos and files ' +
      '(Media), the links at the top and bottom of the website (Menu links), and Site settings.',
    edits: PAGES,
  },
  sermons: {
    label: 'Sermons',
    description: 'Sermons, their recordings, speakers and series.',
    edits: SERMONS,
    // A speaker's or series' photo, added from its form; Media's other photos are for Pages
    adds: ['media'],
    reads: ['old-site-records', 'payload-folders'],
  },
  office: {
    label: 'Office',
    description: 'Bulletins, hymns, the Contact page’s messages and GroupMe announcements.',
    edits: ['bulletins', 'hymns', 'messages', 'groupme-posts'],
  },
  reviewer: {
    label: 'Reviewer',
    description:
      'Reads the pages, sermons, bulletins and hymns, drafts included, and previews them, but ' +
      'changes nothing: for checking wording before it’s published.',
    reads: [...PAGES, ...SERMONS, 'bulletins', 'hymns'],
  },
} as const satisfies Record<string, RoleConfig>

export type RoleName = keyof typeof ROLES

/** Every role, for the database and the role picker */
export const ROLE_OPTIONS = Object.entries(ROLES).map(([value, { label }]) => ({ label, value }))

/** Whether `role` is one of the roles above */
const isRole = (role: unknown): role is RoleName =>
  typeof role === 'string' && Object.hasOwn(ROLES, role)

/**
 * An account, as an access check or the admin is given it, or nobody: anything whose `roles` are
 * an account's roles
 */
export type WithRoles = object | null | undefined

/** The account's roles, leaving out anything that isn't one */
export function rolesOf(user: WithRoles): RoleName[] {
  const roles = user && 'roles' in user ? user.roles : undefined
  return Array.isArray(roles) ? roles.filter(isRole) : []
}

/** Whether the account has any role; without one it can do nothing but look after itself */
export const hasRole = (user: WithRoles): boolean => rolesOf(user).length > 0

export const isAdmin = (user: WithRoles): boolean => rolesOf(user).includes('admin')

const granted = (user: WithRoles, kind: 'edits' | 'adds' | 'reads', slug: Slug) =>
  rolesOf(user).some((role) => (ROLES[role] as RoleConfig)[kind]?.includes(slug))

/** What everyone with a role reads: the activity log, as far as its entries are about what they read */
const EVERY_ROLE_READS: readonly Slug[] = ['activity']

/** Whether the account may add, change, delete and publish `slug`'s items */
export const canEdit = (user: WithRoles, slug: Slug): boolean =>
  isAdmin(user) || granted(user, 'edits', slug)

/** Whether it may add an item to `slug`, perhaps without being able to change one */
export const canAdd = (user: WithRoles, slug: Slug): boolean =>
  canEdit(user, slug) || granted(user, 'adds', slug)

/**
 * Whether it may read `slug` in the admin, drafts and earlier versions included. The admin's menu
 * and dashboard show it exactly these, read-only where it can't edit them.
 */
export const canRead = (user: WithRoles, slug: Slug): boolean =>
  canEdit(user, slug) ||
  granted(user, 'reads', slug) ||
  (hasRole(user) && EVERY_ROLE_READS.includes(slug))
