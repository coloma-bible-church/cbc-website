import type { Payload, TypedUser } from 'payload'

import { draftMode, headers } from 'next/headers'

/**
 * The signed-in user previewing drafts, or null when only published content should be shown.
 * Draft mode alone isn't enough: its cookie only has to match a key that ships with each build,
 * so anyone holding a copy of the build could turn it on.
 */
export async function getPreviewUser(payload: Payload): Promise<TypedUser | null> {
  const { isEnabled } = await draftMode()
  // Reading the headers would make published pages dynamic, so only draft mode does
  if (!isEnabled) return null
  const { user } = await payload.auth({ headers: await headers() })
  return user
}

/**
 * Local API options that read the latest drafts as `user` may see them or, with no user, only
 * what's published. Access is never overridden, so a draft can't reach anyone else.
 */
export const draftOptions = (user: TypedUser | null) =>
  ({ draft: user != null, overrideAccess: false, user }) as const
