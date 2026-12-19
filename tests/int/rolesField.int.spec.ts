// The Roles field on an account: one labeled checkbox per role in a group named Roles
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { ROLE_OPTIONS } from '@/access/roles'
import { RolesField } from '@/collections/Users/RolesField'
import { Users } from '@/collections/Users'

const field = vi.hoisted(() => ({ value: ['reviewer', 'admin'] as unknown, setValue: vi.fn() }))
vi.mock('@payloadcms/ui', () => ({
  useField: () => ({
    disabled: false,
    path: 'roles',
    setValue: field.setValue,
    value: field.value,
  }),
}))

const props = (readOnly = false) =>
  ({ field: { name: 'roles', label: 'Roles' }, path: 'roles', readOnly }) as never

afterEach(() => {
  cleanup()
  field.value = ['reviewer', 'admin']
  field.setValue.mockClear()
})

describe('the Roles field', () => {
  it('is used in place of the default picker', () => {
    const roles = Users.fields.find((f) => 'name' in f && f.name === 'roles')
    expect(roles && 'admin' in roles && roles.admin?.components?.Field).toBe(
      '@/collections/Users/RolesField#RolesField',
    )
  })

  it('is a group named Roles with a named checkbox for each role', () => {
    render(createElement(RolesField, props()))
    const group = screen.getByRole('group', { name: 'Roles' })
    expect(group).toBeTruthy()
    for (const { label, value } of ROLE_OPTIONS) {
      const box = screen.getByRole('checkbox', { name: label }) as HTMLInputElement
      expect(box.checked).toBe(['reviewer', 'admin'].includes(value))
    }
    // What each role allows is the group's description
    expect(group.getAttribute('aria-describedby')).toBeTruthy()
  })

  it('adds a ticked role, keeping the roles in their listed order', () => {
    render(createElement(RolesField, props()))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sermons' }))
    expect(field.setValue).toHaveBeenCalledWith(['admin', 'sermons', 'reviewer'])
  })

  it('takes away an unticked role', () => {
    render(createElement(RolesField, props()))
    fireEvent.click(screen.getByRole('checkbox', { name: 'Admin' }))
    expect(field.setValue).toHaveBeenCalledWith(['reviewer'])
  })

  it('shows no roles ticked for an account with none', () => {
    field.value = null
    render(createElement(RolesField, props()))
    expect(screen.getAllByRole('checkbox').every((box) => !(box as HTMLInputElement).checked)).toBe(
      true,
    )
  })

  it('is read-only for someone who may not change roles', () => {
    render(createElement(RolesField, props(true)))
    expect(screen.getAllByRole('checkbox').every((box) => (box as HTMLInputElement).disabled)).toBe(
      true,
    )
  })
})
