// Media's Alt text label: marked as needed, as Payload marks a required field, while the file is a
// photo or none is chosen yet (src/media/AltLabel.tsx)
import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { AltLabel } from '@/media/AltLabel'
import { altIsNeeded, altMarkedNeeded } from '@/media/altText'

// The form around the label: its fields as Payload's form keeps them
const form = vi.hoisted(() => ({ fields: {} as Record<string, { value: unknown }> }))
vi.mock('@payloadcms/ui', () => ({
  useFormFields: <T>(selector: (context: [typeof form.fields, () => void]) => T) =>
    selector([form.fields, () => undefined]),
  // As Payload's: the label, then an asterisk when it's required, unless it's unstyled
  FieldLabel: ({
    label,
    required,
    unstyled,
  }: {
    label?: string
    required?: boolean
    unstyled?: boolean
  }) =>
    createElement(
      'label',
      { className: unstyled ? 'field-label unstyled' : 'field-label' },
      label,
      required && !unstyled ? createElement('span', { className: 'required' }, '*') : null,
    ),
}))

const field = { name: 'alt', label: 'Alt text' }
const shown = (fields: Record<string, { value: unknown }>, { inForm = true } = {}) => {
  form.fields = fields
  // A form's label is given its field's path; the list's column heading only the field
  const { container } = render(createElement(AltLabel, inForm ? { field, path: 'alt' } : { field }))
  const text = container.textContent
  cleanup()
  return text
}
const chosen = (type: string) => ({ value: new File(['x'], 'upload', { type }) })

describe('Media’s Alt text label', () => {
  afterEach(cleanup)

  it('is marked as needed before any file is chosen', () => {
    expect(shown({})).toBe('Alt text*')
    expect(shown({ file: { value: null }, mimeType: { value: null } })).toBe('Alt text*')
  })

  it('is marked as needed for a photo just chosen, or one saved', () => {
    expect(shown({ file: chosen('image/jpeg') })).toBe('Alt text*')
    expect(shown({ mimeType: { value: 'image/webp' } })).toBe('Alt text*')
  })

  it('isn’t for a PDF, chosen or saved', () => {
    expect(shown({ file: chosen('application/pdf') })).toBe('Alt text')
    expect(shown({ mimeType: { value: 'application/pdf' } })).toBe('Alt text')
  })

  it('goes by the file just chosen, in place of the saved one', () => {
    expect(shown({ file: chosen('image/png'), mimeType: { value: 'application/pdf' } })).toBe(
      'Alt text*',
    )
    expect(shown({ file: chosen('application/pdf'), mimeType: { value: 'image/png' } })).toBe(
      'Alt text',
    )
  })

  it('is the plain label in the Media list’s column heading, which has no form', () => {
    expect(shown({}, { inForm: false })).toBe('Alt text')
  })

  it('agrees with what a save needs', () => {
    for (const type of ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif']) {
      expect(altIsNeeded(type)).toBe(true)
      expect(altMarkedNeeded(undefined, type)).toBe(true)
    }
    expect(altIsNeeded('application/pdf')).toBe(false)
    expect(altMarkedNeeded(undefined, 'application/pdf')).toBe(false)
    expect(altIsNeeded(undefined)).toBe(false)
  })
})
