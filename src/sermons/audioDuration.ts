import { type IAudioMetadata, parseWebStream } from 'music-metadata'

/**
 * What a recording says about itself, length included, or undefined if it can't be read. Streams
 * the whole file: older constant-bitrate MP3s don't record their length, so every frame has to be
 * counted, and M4A files usually keep it, and their tags, at the end.
 */
export async function audioMetadataFromUrl(
  url: string,
  mimeType?: string | null,
  size?: number | null,
): Promise<IAudioMetadata | undefined> {
  let body: ReadableStream<Uint8Array> | undefined
  try {
    const res = await fetch(url)
    if (!res.ok || !res.body) return undefined
    body = res.body
    return await parseWebStream(
      body,
      { mimeType: mimeType ?? undefined, size: size ?? undefined },
      { duration: true },
    )
  } catch {
    return undefined
  } finally {
    await body?.cancel().catch(() => {})
  }
}

/** A recording's length in whole seconds, or undefined if it can't be read */
export async function audioDurationFromUrl(
  url: string,
  mimeType?: string | null,
  size?: number | null,
): Promise<number | undefined> {
  const duration = (await audioMetadataFromUrl(url, mimeType, size))?.format.duration
  return duration ? Math.round(duration) : undefined
}
