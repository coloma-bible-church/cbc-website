import type { Metadata } from 'next'

import { SERVICES, TIME_ZONE } from '@/sermons/services'
import { mergeOpenGraph } from '@/utilities/mergeOpenGraph'

const SITE_NAME = 'Coloma Bible Church'

const dateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'long', timeZone: TIME_ZONE })

/** "October 26, 2026", on the church's calendar */
export const formatSermonDate = (date: string | Date) => dateFormat.format(new Date(date))

/** "Morning worship", "Other": a service's name, for its own page */
export const serviceName = (service?: string | null) =>
  SERVICES.find(({ value }) => value === service)?.label

/** "Morning worship"; nothing for "Other", which says nothing useful in a list */
export const serviceLabel = (service?: string | null) =>
  service === 'other' ? undefined : serviceName(service)

/** "42 MB" */
export function formatFileSize(bytes?: number | null): string | undefined {
  if (!bytes) return undefined
  return bytes < 1_000_000
    ? `${Math.max(1, Math.round(bytes / 1_000))} KB`
    : `${Math.round(bytes / 1_000_000)} MB`
}

/** Shortens text for a meta description, at a word boundary */
export function summarize(text: string, length = 160): string {
  const flat = text.replace(/\s+/g, ' ').trim()
  if (flat.length <= length) return flat
  return `${flat.slice(0, length).replace(/\s+\S*$/, '')}…`
}

/** Title, description, canonical address and Open Graph tags for a sermon page */
export function sermonMetadata({
  title,
  description,
  path,
  noindex,
}: {
  title: string
  description?: string | null
  path: string
  noindex?: boolean
}): Metadata {
  const fullTitle = `${title} | ${SITE_NAME}`
  return {
    title: fullTitle,
    description: description || undefined,
    alternates: { canonical: path },
    openGraph: mergeOpenGraph({ title: fullTitle, description: description || '', url: path }),
    ...(noindex ? { robots: { index: false, follow: true } } : {}),
  }
}

const longDateFormat = new Intl.DateTimeFormat('en-US', { dateStyle: 'full', timeZone: TIME_ZONE })

/** "Sunday, October 26, 2026", on the church's calendar */
export const formatSermonDay = (date: string | Date) => longDateFormat.format(new Date(date))
