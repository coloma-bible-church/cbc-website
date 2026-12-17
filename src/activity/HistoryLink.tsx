'use client'
import { useAuth, useConfig, useDocumentInfo } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { isAdmin } from '@/access/admins'
import type { User } from '@/payload-types'

function ActivityLink({ query, children }: { query: Record<string, string>; children: string }) {
  const {
    config: {
      routes: { admin: adminRoute },
    },
  } = useConfig()
  return (
    <div className="field-type">
      <a
        href={formatAdminURL({
          adminRoute,
          path: `/collections/activity?${new URLSearchParams(query)}`,
        })}
      >
        {children}
      </a>
    </div>
  )
}

// Whose entries only admins see (their audience in ./plugin.ts): accounts, and Contact page
// messages, which editors can read but whose entries they can't
const FOR_ADMINS = ['users', 'messages']

/**
 * A link from an item's sidebar to its entries in the activity log. Shows nothing for an item not
 * yet saved, nor on an account or a message to anyone but an admin, who alone sees their entries.
 */
export function HistoryLink() {
  const { id, collectionSlug, globalSlug } = useDocumentInfo()
  const { user } = useAuth<User>()
  if (globalSlug) {
    return (
      <ActivityLink query={{ 'where[itemType][equals]': globalSlug }}>
        History of this item
      </ActivityLink>
    )
  }
  if (!collectionSlug || id == null) return null
  if (FOR_ADMINS.includes(collectionSlug) && !isAdmin(user)) return null
  return (
    <ActivityLink
      query={{
        'where[and][0][itemType][equals]': collectionSlug,
        'where[and][1][docId][equals]': String(id),
      }}
    >
      {collectionSlug === 'users' ? 'History of this account' : 'History of this item'}
    </ActivityLink>
  )
}

/** On an account: what that person did, as far as whoever is looking may see */
export function ChangesByPerson() {
  const { id } = useDocumentInfo()
  if (id == null) return null
  return (
    <ActivityLink query={{ 'where[user][equals]': String(id) }}>
      What this person changed
    </ActivityLink>
  )
}
