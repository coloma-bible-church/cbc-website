'use client'
import { useConfig, useDocumentEvents, useFormFields } from '@payloadcms/ui'
import { formatAdminURL } from 'payload/shared'
import React, { useEffect, useState } from 'react'

import { HeroCropPreview } from './HeroCropPreview'
import type { HeroBand, PreviewPhoto } from './heroCrop'
import { linkedPageSlug, missingPageWarning } from './siteLink'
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

/** How long after the last keystroke "Goes to" looks for the page */
const PAGE_LOOKUP_DELAY = 400

/**
 * "Goes to"'s afterInput (goesToField): says so when the address names a page in Pages that isn't
 * published, or isn't there at all. Only a warning, so it says nothing while it's looking, or when
 * the lookup fails.
 */
export function MissingPageWarning({ path }: { path: string }) {
  const value = useFormFields(([fields]) => fields[path]?.value)
  const slug = linkedPageSlug(typeof value === 'string' ? value : undefined)
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  const [missing, setMissing] = useState<string>()

  useEffect(() => {
    if (slug === undefined) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      const url = formatAdminURL({ apiRoute, serverURL, path: '/pages' })
      // Someone signed in is given drafts too, so only a published page counts
      const query =
        `where[slug][equals]=${encodeURIComponent(slug)}&where[_status][equals]=published` +
        '&limit=1&depth=0&select[slug]=true'
      fetch(`${url}?${query}`, { credentials: 'include', signal: controller.signal })
        .then((res) => (res.ok ? (res.json() as Promise<{ docs: unknown[] }>) : undefined))
        .then((found) => {
          if (found) setMissing(found.docs.length > 0 ? undefined : slug)
        })
        .catch(() => {
          // The address changed meanwhile, or offline
        })
    }, PAGE_LOOKUP_DELAY)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [apiRoute, serverURL, slug])

  return (
    <FieldWarning
      message={slug !== undefined && missing === slug ? missingPageWarning(slug) : undefined}
    />
  )
}

// Each photo's details as last looked up, to show while it's looked up again: choosing it again, or
// the field being drawn again, shows its warning and preview at once
const photos = new Map<string, PreviewPhoto>()

/** The fields of a Media item the warning and the preview need */
const PHOTO_SELECT = ['width', 'height', 'focalX', 'focalY', 'url', 'updatedAt', 'sizes']

/** The id of the photo an upload field holds: its id, or the photo itself once it's populated */
const photoId = (value: unknown): string | undefined => {
  if (typeof value === 'number' || (typeof value === 'string' && value)) return String(value)
  if (value && typeof value === 'object' && 'id' in value) return photoId(value.id)
  return undefined
}

/**
 * The photo an upload field holds, looked up in Media (GET /api/media/<id>): the one place the
 * admin asks for a chosen photo's details. It's looked up again when something is saved in a drawer,
 * such as the photo's new focal point. Undefined while it's first being looked up, when none is
 * chosen, or when the lookup fails: what's built on it is only a hint.
 */
function useChosenPhoto(path: string): PreviewPhoto | undefined {
  const id = photoId(useFormFields(([fields]) => fields[path]?.value))
  const {
    config: {
      routes: { api: apiRoute },
      serverURL,
    },
  } = useConfig()
  // Saves made in drawers over this form
  const { mostRecentUpdate } = useDocumentEvents()
  const [looked, setLooked] = useState<{ id: string; photo: PreviewPhoto }>()
  const photo = id === undefined ? undefined : looked?.id === id ? looked.photo : photos.get(id)

  useEffect(() => {
    if (id === undefined) return
    const controller = new AbortController()
    const url = formatAdminURL({ apiRoute, serverURL, path: `/media/${encodeURIComponent(id)}` })
    const select = PHOTO_SELECT.map((name) => `select[${name}]=true`).join('&')
    fetch(`${url}?depth=0&${select}`, { credentials: 'include', signal: controller.signal })
      .then((res) => (res.ok ? (res.json() as Promise<PreviewPhoto>) : undefined))
      .then((doc) => {
        if (!doc) return
        photos.set(id, doc)
        setLooked({ id, photo: doc })
      })
      .catch(() => {
        // Another photo chosen meanwhile, or offline: the warning is only a hint
      })
    return () => controller.abort()
  }, [apiRoute, id, mostRecentUpdate, serverURL])

  return photo
}

/**
 * A hero photo field's afterInput (withWidePhotoWarning): looks up the photo chosen, says what's
 * wrong with it for the wide band at the top of the page, if anything, and shows how that band
 * crops it on a phone and on a computer (HeroCropPreview).
 */
export function WidePhotoWarning({
  path,
  band = 'full',
}: {
  path: string
  band?: HeroBand | 'heading'
}) {
  const photo = useChosenPhoto(path)
  // A page heading's band depends on its Height, the field beside the photo
  const size = useFormFields(([fields]) => fields[path.replace(/[^.]*$/, 'size')]?.value)
  const shape: HeroBand = band === 'heading' ? (size === 'tall' ? 'full' : 'compact') : band
  return (
    <>
      <FieldWarning message={photo ? widePhotoWarning(photo) : undefined} />
      {photo ? <HeroCropPreview band={shape} photo={photo} /> : null}
    </>
  )
}
