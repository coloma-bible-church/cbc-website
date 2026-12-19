/**
 * A Media file's address with its version on the end: `cacheTag`, the item's updatedAt, encoded,
 * after a `?` (/api/media/file/photo.webp?2026-12-15T02%3A29%3A50.884Z). A changed or replaced
 * file then gets a new address, so a browser may keep what an address gave it without asking again
 * (src/media/fileCache.ts). The address as given without a cacheTag, and '' without an address.
 *
 * Payload's paths (e.g. `/api/media/file/image.webp`) are kept relative, as the
 * site's own; src/media/publicUrl.ts moves a Media file's to storage for pages.
 */
export const getMediaUrl = (url: string | null | undefined, cacheTag?: string | null): string => {
  if (!url) return ''

  if (cacheTag && cacheTag !== '') {
    cacheTag = encodeURIComponent(cacheTag)
  }

  return cacheTag ? `${url}?${cacheTag}` : url
}
