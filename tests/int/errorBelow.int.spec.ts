// A number with its error in full under it (src/fields/ErrorBelow.tsx), as a sermon's passage
// numbers are: the error tied to the input, so a screen reader hears it there too
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { Field, NumberFieldClientProps } from 'payload'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { Sermons } from '@/collections/Sermons'
import { NumberWithErrorBelow } from '@/fields/ErrorBelow'

// The field's state in the admin's form
const form = vi.hoisted(() => ({
  value: null as number | null,
  showError: false,
  errorMessage: undefined as string | undefined,
  setValue: vi.fn(),
}))
// Payload's pieces around the input: its label, for the input's id, and the form's state
vi.mock('@payloadcms/ui', async () => {
  const { createElement: h } = await import('react')
  return {
    fieldBaseClass: 'field-type',
    FieldLabel: ({ label, path }: { label: string; path: string }) =>
      h('label', { htmlFor: `field-${path.replace(/\./g, '__')}` }, label),
    useField: ({
      path,
      potentiallyStalePath,
    }: {
      path?: string
      potentiallyStalePath?: string
    }) => ({
      path: path ?? potentiallyStalePath,
      disabled: false,
      value: form.value,
      setValue: form.setValue,
      showError: form.showError,
      errorMessage: form.errorMessage,
    }),
  }
})

const PROBLEM = 'The passage ends before it starts.'

// A sermon's End verse, in its first passage
const passages = Sermons.fields.find(
  (field): field is Extract<Field, { type: 'array' }> =>
    'name' in field && field.name === 'passages' && field.type === 'array',
)!
const endVerse = passages.fields
  .flatMap((field) => ('fields' in field ? field.fields : [field]))
  .find((field) => 'name' in field && field.name === 'endVerse')
const shown = () =>
  createElement(NumberWithErrorBelow, {
    field: endVerse as unknown as NumberFieldClientProps['field'],
    path: 'passages.0.endVerse',
  })

const input = () => screen.getByLabelText('End verse') as HTMLInputElement
// What the elements the input's aria-describedby names say, in order
const described = () =>
  (input().getAttribute('aria-describedby') ?? '')
    .split(' ')
    .filter(Boolean)
    .map((id) => document.getElementById(id)?.textContent ?? `(no #${id})`)

afterEach(() => {
  cleanup()
  Object.assign(form, { value: null, showError: false, errorMessage: undefined })
  form.setValue.mockReset()
})

describe('a number with its error below it', () => {
  it('is Payload’s number input, labeled, with what’s typed kept as a number', () => {
    form.value = 3
    const { container } = render(shown())
    expect(input().type).toBe('number')
    expect(input().value).toBe('3')
    expect([input().min, input().max, input().step]).toEqual(['1', '176', '1'])
    // Payload's classes and width, so it looks as Payload's does
    const wrapper = container.firstElementChild as HTMLElement
    expect(wrapper.className).toBe('field-type number')
    expect(wrapper.style.getPropertyValue('--field-width')).toBe('15%')

    fireEvent.change(input(), { target: { value: '21' } })
    expect(form.setValue).toHaveBeenLastCalledWith(21)
    fireEvent.change(input(), { target: { value: '' } })
    expect(form.setValue).toHaveBeenLastCalledWith(null)
  })

  it('is marked invalid and described by its error while there is one, and not after', () => {
    const { container, rerender } = render(shown())
    expect(input().hasAttribute('aria-invalid')).toBe(false)
    expect(input().hasAttribute('aria-describedby')).toBe(false)

    // Before the editor tries to publish, nothing
    form.errorMessage = PROBLEM
    rerender(shown())
    expect(input().hasAttribute('aria-invalid')).toBe(false)
    expect(screen.queryByRole('alert')).toBeNull()

    // Then the message in full under the input, announced as it appears, and tied to the input
    form.showError = true
    rerender(shown())
    expect(screen.getByRole('alert').textContent).toBe(PROBLEM)
    expect(input().getAttribute('aria-invalid')).toBe('true')
    expect(described()).toEqual([PROBLEM])
    expect((container.firstElementChild as HTMLElement).classList.contains('error')).toBe(true)

    // Fixed: no error, and nothing left pointing at one
    form.showError = false
    form.errorMessage = undefined
    rerender(shown())
    expect(screen.queryByRole('alert')).toBeNull()
    expect(input().hasAttribute('aria-invalid')).toBe(false)
    expect(input().hasAttribute('aria-describedby')).toBe(false)
  })
})
