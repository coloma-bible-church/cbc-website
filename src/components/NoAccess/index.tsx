import type { Payload, TypedUser } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { hasRole } from '@/access/roles'

import './index.scss'

const baseClass = 'no-access'

/**
 * On the dashboard of an account with no role, the only thing there: it can sign in, but sees
 * nothing in the menu and can change nothing but its own name and password.
 */
export function NoAccess({ payload, user }: { payload: Payload; user?: TypedUser | null }) {
  if (!user || hasRole(user)) return null
  const adminRoute = payload.config.routes.admin
  return (
    <section className={baseClass}>
      <p className={`${baseClass}__message`}>
        Your account has no access yet. Ask an admin to give it a role.
      </p>
      <p>
        <a href={formatAdminURL({ adminRoute, path: '/account' })}>Change your name or password</a>
      </p>
    </section>
  )
}
