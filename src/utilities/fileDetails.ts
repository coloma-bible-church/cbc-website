import { formatDuration } from '@/sermons/urls'
import { formatFileSize } from '@/utilities/format'

/**
 * What a file is, the one way the site writes it beside a link to one: its type, how long it
 * plays and its size, each only if known, with commas between: "PDF, 338 KB", "MP3, 43 min,
 * 29 MB". Leave out the type where the link's own words already say it ("Open the PDF" says
 * "338 KB"). Nothing at all when none is known.
 */
export function fileDetails({
  type,
  seconds,
  bytes,
}: {
  /** "PDF", "MP3" */
  type?: string
  /** How long a recording plays */
  seconds?: number | null
  bytes?: number | null
}): string | undefined {
  const known = [type, formatDuration(seconds), formatFileSize(bytes)].filter(Boolean)
  return known.length ? known.join(', ') : undefined
}
