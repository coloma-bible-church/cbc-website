// When a Media item needs alt text. Nothing here is server- or browser-only, so the collection's
// check (src/collections/Media.ts) and the admin's label (./AltLabel) share it.

/** Whether a file of this type needs alt text: a photo does; a PDF or other file doesn't */
export const altIsNeeded = (mimeType: unknown) => String(mimeType ?? '').startsWith('image/')

/**
 * Whether the admin's form marks Alt text as needed, with the asterisk of every required field:
 * for the file just chosen when there is one, else for the item's saved file. Before any file is
 * chosen it is marked, since most uploads are photos.
 */
export function altMarkedNeeded(chosenFile: unknown, savedMimeType: unknown): boolean {
  const type =
    chosenFile && typeof chosenFile === 'object' && 'type' in chosenFile
      ? (chosenFile as { type: unknown }).type
      : savedMimeType
  return !type || altIsNeeded(type)
}
