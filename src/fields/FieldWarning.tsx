'use client'
import { useConfig, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import { isAfterToday, widePhotoWarning } from './warnings'

import './FieldWarning.scss'

const baseClass = 'field-warning'

/**
 * A warning right under a field's input, in its help's type but colored as a warning, with a
 * triangle. The region is always on the page, empty until there's a warning, so screen readers
 * announce a warning as it appears (politely, after what they're reading). Nothing on the page
 * shows while there's none.
 */
export function FieldWarning({ message }: { message?: string }) {
  return (
    <div className={baseClass} role="status">
      {message ? (
        <p className={`field-description ${baseClass}__note`}>
          <svg
            aria-hidden="true"
            className={`${baseClass}__icon`}
            focusable="false"
            viewBox="0 0 24 24"
          >
            <path d="M12 3 2 21h20L12 3Z" />
            <path d="M12 10v5M12 18h.01" />
          </svg>
          <span>{message}</span>
        </p>
      ) : null}
    </div>
  )
}

/**
 * A date field's afterInput: `message` while the day picked is after today in Coloma
 * (futureDateWarning in src/fields/warnings.ts)
 */
export function FutureDateWarning({ path, message }: { path: string; message: string }) {
  const value = useFormFields(([fields]) => fields[path]?.value)
  return <FieldWarning message={isAfterToday(value) ? message : undefined} />
}

type PhotoSize = { width?: number | null; height?: number | null }

// Each photo's size, once looked up: choosing it again, or the field being drawn again, shows its
// warning at once rather than after another lookup
const photoSizes = new Map<string, PhotoSize>()

/** The id of the photo an upload field holds: its id, or the photo itself once it's populated */
const photoId = (value: unknown): string | undefined => {
  if (typeof value === 'number' || (typeof value === 'string' && value)) return String(value)
  if (value && typeof value === 'object' && 'id' in value) return photoId(value.id)
  return undefined
}

/**
 * A hero photo field's afterInput (withWidePhotoWarning): looks up the size of the photo chosen and
 * says what's wrong with it for the wide band at the top of the page, if anything
 */
export function WidePhotoWarning({ path }: { path: string }) {
  const id = photoId(useFormFields(([fields]) => fields[path]?.value))
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [looked, setLooked] = useState<{ id: string; size: PhotoSize }>()
  const size = id === undefined ? undefined : looked?.id === id ? looked.size : photoSizes.get(id)

  useEffect(() => {
    if (id === undefined || photoSizes.has(id)) return
    const controller = new AbortController()
    const url = formatAdminURL({ apiRoute, serverURL, path: `/media/${encodeURIComponent(id)}` })
    fetch(`${url}?depth=0&select[width]=true&select[height]=true`, {
      credentials: 'include',
      signal: controller.signal,
    })
      .then((res) => (res.ok ? (res.json() as Promise<PhotoSize>) : undefined))
      .then((doc) => {
        if (!doc) return
        const found = { width: doc.width, height: doc.height }
        photoSizes.set(id, found)
        setLooked({ id, size: found })
      })
      .catch(() => {
        // Another photo chosen meanwhile, or offline: the warning is only a hint
      })
    return () => controller.abort()
  }, [apiRoute, id, serverURL])

  return <FieldWarning message={size ? widePhotoWarning(size) : undefined} />
}
