'use client'
import { FieldLabel, fieldBaseClass, useField } from '@payloadcms/ui'
import type { NumberFieldClientProps } from 'payload'
import React, { type CSSProperties } from 'react'

/** A field's input's id, as Payload gives it: "field-" and the path, with __ for each dot */
const inputId = (path: string) => `field-${path.replace(/\./g, '__')}`

/** The id of a field's error under it: its input's and "-error" */
const errorId = (path: string) => `${inputId(path)}-error`

/**
 * A field's error in full, under it where its help would go, for a field too narrow for Payload's
 * error tooltip, which cuts the message off after a word or two. Screen readers announce it as it
 * appears, and the input names it in its aria-describedby (NumberWithErrorBelow).
 */
export function ErrorBelow({ path }: { path: string }) {
  const { errorMessage, showError } = useField({ path })
  if (!showError || !errorMessage) return null
  return (
    // Payload's darker error red, readable on the form in light and dark mode
    <p
      className="field-description"
      id={errorId(path)}
      role="alert"
      style={{ color: 'var(--theme-error-650)' }}
    >
      {errorMessage}
    </p>
  )
}

/**
 * Payload's number field, drawn here with its error in full under it (ErrorBelow) in place of
 * Payload's tooltip, for a number too narrow for that. Payload's own input takes no aria
 * attributes, so this one is ours: while there's an error, it's marked invalid and described by
 * the error, so a screen reader that comes to it later still hears what to fix. The same classes
 * as Payload's, so it looks and behaves the same, red border included.
 */
export function NumberWithErrorBelow({
  field,
  path: pathFromProps,
  readOnly,
}: NumberFieldClientProps) {
  const { disabled, errorMessage, path, setValue, showError, value } = useField<number | null>({
    potentiallyStalePath: pathFromProps,
  })
  const invalid = showError && Boolean(errorMessage)
  const { admin, label, localized, max, min, required } = field
  // As Payload's: a set width, or a share of the row
  const style = (
    admin?.width ? { '--field-width': admin.width } : { flex: '1 1 auto' }
  ) as CSSProperties
  return (
    <div
      className={[
        fieldBaseClass,
        'number',
        showError && 'error',
        (readOnly || disabled) && 'read-only',
      ]
        .filter(Boolean)
        .join(' ')}
      style={style}
    >
      <FieldLabel label={label} localized={localized} path={path} required={required} />
      <div className={`${fieldBaseClass}__wrap`}>
        <div>
          <input
            aria-describedby={invalid ? errorId(path) : undefined}
            aria-invalid={invalid || undefined}
            disabled={readOnly || disabled}
            id={inputId(path)}
            max={max}
            min={min}
            name={path}
            onChange={(event) => {
              const number = parseFloat(event.target.value)
              setValue(Number.isNaN(number) ? null : number)
            }}
            // As Payload's: scrolling the page over it leaves the number alone
            onWheel={(event) => event.currentTarget.blur()}
            // Whole numbers, Payload's default
            step={1}
            type="number"
            value={typeof value === 'number' ? value : ''}
          />
        </div>
        <ErrorBelow path={path} />
      </div>
    </div>
  )
}
