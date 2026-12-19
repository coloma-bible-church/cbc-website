import React from 'react'

import { ROLES } from '@/access/roles'

import './RolesDescription.scss'

/**
 * Under an account's roles: what each lets the person do, from src/access/roles.ts, so the list
 * can't drift from what the site allows.
 */
export function RolesDescription() {
  return (
    <div className="field-description field-description-roles">
      <p>
        Pick every role the person needs; each adds what it lets them do. With none, they can sign
        in and change their own name and password, and nothing else.
      </p>
      <ul>
        {Object.entries(ROLES).map(([value, { label, description }]) => (
          <li key={value}>
            <strong>{label}:</strong> {description}
          </li>
        ))}
      </ul>
    </div>
  )
}
