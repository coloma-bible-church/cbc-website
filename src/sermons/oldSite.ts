/**
 * Everything the old Church Plant Media admin shows for each sermon and file, as
 * scripts/export-old-site.js saves it. The import keeps each page as an old-site record, so
 * nothing the old site knew is lost when it goes away.
 */

/** One input, select or textarea of a page's form */
export type OldSiteField = { name: string; value: string; label?: string; checked?: boolean }

/** One sermon's or file's page in the old admin */
export type OldSitePage = {
  /** Its row in the admin's list: the columns and links shown there */
  list?: {
    id?: string
    listed?: Record<string, string>
    statusClass?: string | null
    links?: string[]
  }
  form?: OldSiteField[]
  /** Labelled text that isn't a form field, e.g. "Uploaded By: Stephen Miller" */
  info?: string[]
}

export type OldSiteExport = {
  started?: string
  finished?: string
  sermons: Record<string, OldSitePage>
  files: Record<string, OldSitePage>
}

export type OldSiteRecordKind = 'sermon' | 'file'

export type OldSiteRecord = {
  kind: OldSiteRecordKind
  oldId: number
  /** The sermon's title or the file's name */
  title: string
  data: OldSitePage
}

export const fieldValue = (page: OldSitePage, name: string) =>
  page.form?.find((f) => f.name === name)?.value

/** A file's name, as its page gives it ("Filename: 5_16_21-a-m.mp3") or its preview links to it */
export function oldFileName(page: OldSitePage): string | undefined {
  const labelled = page.info
    ?.map((text) => /^Filename:\s*(.+)$/.exec(text)?.[1]?.trim())
    .find(Boolean)
  if (labelled) return labelled
  const link = page.list?.links?.find((href) => /^https?:\/\//.test(href))
  try {
    return link
      ? decodeURIComponent(new URL(link).pathname.split('/').pop() ?? '') || undefined
      : undefined
  } catch {
    // A malformed link names no file
    return undefined
  }
}

/** Every page of the export as a record, sermons first, each in old id order */
export function oldSiteRecords(dump: OldSiteExport): OldSiteRecord[] {
  const records = (kind: OldSiteRecordKind, pages: Record<string, OldSitePage>) =>
    Object.entries(pages)
      .filter(([id]) => /^\d+$/.test(id))
      .map(([id, data]) => ({
        kind,
        oldId: Number(id),
        title:
          cleanTitle(kind === 'sermon' ? fieldValue(data, 'title') : oldFileName(data)) || `#${id}`,
        data,
      }))
      .sort((a, b) => a.oldId - b.oldId)
  return [...records('sermon', dump.sermons ?? {}), ...records('file', dump.files ?? {})]
}

const cleanTitle = (text?: string) => (text ?? '').replace(/\s+/g, ' ').trim()

/** The old file id of each file name, the lowest when a name is listed twice */
export function oldFileIds(dump: OldSiteExport): Map<string, number> {
  const ids = new Map<string, number>()
  for (const r of oldSiteRecords(dump)) {
    if (r.kind === 'file' && !ids.has(r.title)) ids.set(r.title, r.oldId)
  }
  return ids
}

/** The names of the files the old site's sermons give as their audio */
export function sermonFileNames(dump: OldSiteExport): Set<string> {
  const names = new Map(
    Object.entries(dump.files ?? {}).map(([id, page]) => [id, oldFileName(page)]),
  )
  const used = new Set<string>()
  for (const page of Object.values(dump.sermons ?? {})) {
    const name = names.get(fieldValue(page, 'audio') ?? '')
    if (name) used.add(name)
  }
  return used
}

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
  rsquo: '’',
  lsquo: '‘',
  rdquo: '”',
  ldquo: '“',
  ndash: '–',
  mdash: '—',
  hellip: '…',
}

/** Text as it reads, without the markup and character references of the old site's HTML */
const plainText = (html: string) =>
  html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(#x[\da-f]+|#\d+|\w+);/gi, (entity, ref: string) => {
      const code = /^#x/i.test(ref)
        ? parseInt(ref.slice(2), 16)
        : ref.startsWith('#')
          ? Number(ref.slice(1))
          : NaN
      if (Number.isInteger(code) && code > 0 && code <= 0x10ffff) return String.fromCodePoint(code)
      return ENTITIES[ref.toLowerCase()] ?? entity
    })
    .replace(/\s+/g, ' ')
    .trim()

// Payload's longest text value by default; a record is never near it, but must never fail on it
const MAX_SEARCH_TEXT = 40_000

/**
 * The text of every string in a record, for the admin's search: each distinct string once, so
 * "Pruitt" finds a recording whose tags name him
 */
export function searchTextOf(...values: unknown[]): string {
  const seen = new Set<string>()
  const visit = (value: unknown) => {
    if (typeof value === 'string') {
      const text = plainText(value)
      if (text) seen.add(text)
    } else if (Array.isArray(value)) value.forEach(visit)
    else if (value && typeof value === 'object') Object.values(value).forEach(visit)
  }
  values.forEach(visit)
  return [...seen].join(' | ').slice(0, MAX_SEARCH_TEXT)
}

/**
 * What a recording's own tags (ID3 or MP4) say, every tag as the file has it, for its record.
 * Pictures and other binary values become their size, so the record stays small.
 */
export function fileTagsOf(metadata: {
  format?: object
  native?: Record<string, { id: string; value: unknown }[]>
}): Record<string, unknown> {
  const plain = (value: unknown): unknown => {
    if (value instanceof Uint8Array) return `(${value.byteLength} bytes)`
    // An M4A's creation and modification times: when it was recorded, which may date it
    if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString()
    if (Array.isArray(value)) return value.map(plain)
    if (value && typeof value === 'object') {
      return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, plain(v)]))
    }
    return typeof value === 'bigint' ? Number(value) : value
  }
  const format = Object.fromEntries(
    Object.entries(metadata.format ?? {}).filter(
      ([key, value]) => value !== undefined && !['trackInfo', 'chapters'].includes(key),
    ),
  )
  return plain({ format, tags: metadata.native ?? {} }) as Record<string, unknown>
}
