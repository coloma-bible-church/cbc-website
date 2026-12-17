// A bulletin's PDF, as Payload's own file route serves it. Both the bulletins' clean addresses
// (/bulletins/2026-12-13.pdf) and the previews read the PDF through this.
import { handleEndpoints, type SanitizedConfig } from 'payload'

/** Payload's own address for a bulletin's PDF, which keeps working: /api/bulletins/file/<name> */
export const bulletinFilePath = (filename: string) =>
  `/api/bulletins/file/${encodeURIComponent(filename)}`

/**
 * The PDF stored as `filename`, through Payload's file route: the collection's read access, the
 * file from Azure (or public/bulletins without it), and the route's own headers (its type and
 * size, ETag, ranges). `request`, when given, is the visitor's: its headers (a range, an ETag to
 * check, who's signed in) and its cancellation are passed on.
 */
export function bulletinFileResponse({
  config,
  filename,
  request,
}: {
  config: Promise<SanitizedConfig> | SanitizedConfig
  filename: string
  request?: Request
}): Promise<Response> {
  const path = bulletinFilePath(filename)
  return handleEndpoints({
    config,
    path,
    request: new Request(new URL(path, request?.url ?? 'http://localhost'), {
      headers: request?.headers,
      signal: request?.signal,
    }),
  })
}
