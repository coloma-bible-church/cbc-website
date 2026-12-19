'use client'
import { useField } from '@payloadcms/ui'
import React from 'react'

/**
 * A field's error in full, under it where its help would go, for a field too narrow for Payload's
 * error tooltip, which cuts the message off after a word or two. Use it as the field's
 * Description, and NoErrorTooltip as its Error.
 */
export function ErrorBelow({ path }: { path: string }) {
  const { errorMessage, showError } = useField({ path })
  if (!showError || !errorMessage) return null
  return (
    // Payload's darker error red, readable on the form in light and dark mode
    <p className="field-description" role="alert" style={{ color: 'var(--theme-error-650)' }}>
      {errorMessage}
    </p>
  )
}

/** In place of Payload's error tooltip, where ErrorBelow shows the message */
export const NoErrorTooltip = () => null
