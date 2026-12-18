import type { Payload, TypedUser } from 'payload'

import { draftMode, headers } from 'next/headers'

import { canRead, hasRole, type Slug } from '@/access/roles'

/**
 * The signed-in user previewing drafts, or null when only published content should be shown: an
 * account with no role reads no drafts. Draft mode alone isn't enough: its cookie only has to
 * match a key that ships with each build, so anyone holding a copy of the build could turn it on.
 */
export async function getPreviewUser(payload: Payload): Promise<TypedUser | null> {
  const { isEnabled } = await draftMode()
  // Reading the headers would make published pages dynamic, so only draft mode does
  if (!isEnabled) return null
  const { user } = await payload.auth({ headers: await headers() })
  return hasRole(user) ? user : null
}

/**
 * Local API options that read `slug`'s latest drafts as `user` may see them or, with no user, only
 * what's published. Access is never overridden, so a draft can't reach anyone else. An account
 * whose roles don't read `slug`'s drafts (src/access/roles.ts) gets what's published, as a
 * visitor would: asking it for drafts would hide anything with a newer draft.
 */
export const draftOptions = (user: TypedUser | null, slug: Slug) =>
  ({ draft: user != null && canRead(user, slug), overrideAccess: false, user }) as const
