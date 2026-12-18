import type { Access } from 'payload'

import { canAdd, canEdit, canRead, type Slug, type WithRoles } from './roles'

// Access rules from what ./roles.ts says each role may do. Every collection and global gives each
// operation one of these (or a rule of its own): one left out would let in any signed-in account,
// even one with no role, which is Payload's default.

/** Accounts whose roles edit `slug`: add, change, delete and publish */
export const editorsOf =
  (slug: Slug): Access =>
  ({ req: { user } }) =>
    canEdit(user, slug)

/** Accounts whose roles may add to `slug`, if not change what's there */
export const addersOf =
  (slug: Slug): Access =>
  ({ req: { user } }) =>
    canAdd(user, slug)

/** Accounts whose roles read `slug` in the admin, drafts and earlier versions included */
export const readersOf =
  (slug: Slug): Access =>
  ({ req: { user } }) =>
    canRead(user, slug)

/**
 * Everyone reads what's published; those whose roles read `slug` read its drafts too. Without
 * this, anyone could read an unpublished draft by asking for it (?draft=true).
 */
export const publishedOrReadersOf =
  (slug: Slug): Access =>
  ({ req: { user } }) =>
    canRead(user, slug) || { _status: { equals: 'published' } }

/**
 * For `admin.hidden`: the admin's menu and dashboard show `slug` only to those who read it there,
 * and its pages are not found for anyone else. Forms that pick from it, like a sermon's speaker,
 * still open it in a drawer.
 */
export const hiddenUnlessReader =
  (slug: Slug) =>
  ({ user }: { user: WithRoles }): boolean =>
    !canRead(user, slug)
