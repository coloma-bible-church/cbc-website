import type { CollectionSlug, GlobalSlug } from 'payload'

/**
 * Who can do what in the admin: the one place that says what each role allows. An account has any
 * combination of roles and may do what any of them allows. With none, it can sign in and change
 * its own name and password, and nothing else. The collections' and globals' access, the admin's
 * menu and dashboard, and the endpoints all ask this file (through ./byRole.ts), so a role is
 * changed here and nowhere else. It holds no server code, so the admin's own components use it too.
 *
 * Adding a role: add it to ROLES, then make a migration for its new option, as "Adding a role
 * later" in docs/OPERATIONS.md says.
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
  // Hidden and no longer used (the footer's links are the Header's), until its tables are dropped
  'footer',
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

/**
 * Roles that have become others. A migration gave every account with one the roles it became,
 * which is what the account shows and is saved with from then on; it still counts as them until
 * a later change removes it. Kept as an option (so the database keeps it for the build before)
 * but hidden from the role picker.
 */
export const OLD_ROLES = {
  // Before roles combined (December 2026), every editor could do all three
  editor: { label: 'Editor (old)', became: ['pages', 'sermons', 'office'] },
} as const satisfies Record<string, { label: string; became: readonly RoleName[] }>

/** Every role in this file, for the database: the current ones, then the old */
export const ROLE_OPTIONS = [...Object.entries(ROLES), ...Object.entries(OLD_ROLES)].map(
  ([value, { label }]) => ({ label, value }),
)

/** Those the role picker offers */
export const isCurrentRole = (role: unknown): role is RoleName =>
  typeof role === 'string' && Object.hasOwn(ROLES, role)

/**
 * An account, as an access check or the admin is given it, or nobody: anything whose `roles` are
 * an account's roles
 */
export type WithRoles = object | null | undefined

/** Roles as an account should keep them: each old role as the ones it became, without repeats */
export function currentRoles(roles: unknown): RoleName[] {
  const result = new Set<RoleName>()
  for (const role of Array.isArray(roles) ? roles : []) {
    if (isCurrentRole(role)) result.add(role)
    else if (typeof role === 'string' && Object.hasOwn(OLD_ROLES, role)) {
      for (const became of OLD_ROLES[role as keyof typeof OLD_ROLES].became) result.add(became)
    }
  }
  return [...result]
}

/** The account's roles, an old one counting as the ones it became */
export const rolesOf = (user: WithRoles): RoleName[] =>
  currentRoles(user && 'roles' in user ? user.roles : undefined)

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
