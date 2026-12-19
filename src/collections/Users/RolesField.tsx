'use client'
import { useField } from '@payloadcms/ui'
import type { SelectFieldClientProps } from 'payload'
import React, { useId } from 'react'

import { ROLE_OPTIONS as OPTIONS, type RoleName } from '@/access/roles'

import { RolesDescription } from './RolesDescription'

import './RolesField.scss'

const ROLE_OPTIONS = OPTIONS as { label: string; value: RoleName }[]

/**
 * An account's roles as one labeled checkbox for each, in a group named Roles, in place of
 * Payload's chip picker, which has no name for a screen reader, tiny Remove buttons and chips
 * that can be dragged. The value is still the list of role names, so nothing in the database
 * changes. Only admins change it (the field's access), so for everyone else the boxes are
 * read-only.
 */
export const RolesField: React.FC<SelectFieldClientProps> = ({
  field,
  path: pathFromProps,
  readOnly,
}) => {
  const { disabled, path, setValue, value } = useField<RoleName[] | null>({
    potentiallyStalePath: pathFromProps,
  })
  const id = useId()
  const descriptionId = `${id}-description`
  const chosen = Array.isArray(value) ? value : []
  const locked = Boolean(readOnly || disabled)

  const toggle = (role: RoleName, on: boolean) => {
    // Keep the roles in the order they're listed in, whatever order they were ticked in
    setValue(
      ROLE_OPTIONS.map((option) => option.value).filter((name) =>
        name === role ? on : chosen.includes(name),
      ),
    )
  }

  return (
    <fieldset
      aria-describedby={descriptionId}
      className="roles-field field-type"
      id={`field-${path.replace(/\./g, '__')}`}
    >
      <legend className="roles-field__legend">
        {typeof field.label === 'string' ? field.label : 'Roles'}
      </legend>
      <div className="roles-field__options">
        {ROLE_OPTIONS.map((option) => (
          <label className="roles-field__option" key={option.value}>
            <input
              checked={chosen.includes(option.value)}
              disabled={locked}
              name={`${path}-${option.value}`}
              onChange={(event) => toggle(option.value, event.target.checked)}
              type="checkbox"
            />
            <span>{option.label}</span>
          </label>
        ))}
      </div>
      <div id={descriptionId}>
        <RolesDescription />
      </div>
    </fieldset>
  )
}
