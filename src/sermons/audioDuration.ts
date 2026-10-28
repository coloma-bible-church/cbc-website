import { parseWebStream } from 'music-metadata'

/**
 * A recording's length in whole seconds, or undefined if it can't be read. Streams the whole
 * file: older constant-bitrate MP3s don't record their length, so every frame has to be counted,
 * and M4A files usually keep it at the end.
 */
export async function audioDurationFromUrl(
  url: string,
  mimeType?: string | null,
  size?: number | null,
): Promise<number | undefined> {
  const res = await fetch(url)
  if (!res.ok || !res.body) return undefined
  try {
    const { format } = await parseWebStream(
      res.body,
      { mimeType: mimeType ?? undefined, size: size ?? undefined },
      { duration: true },
    )
    return format.duration ? Math.round(format.duration) : undefined
  } catch {
    return undefined
  } finally {
    await res.body.cancel().catch(() => {})
  }
}
