// Long enough for any error a service explains itself with, short enough for one log line
const MAX_LENGTH = 500

type ErrorBody = {
  // Microsoft Graph: { error: { code: 'ErrorAccessDenied', message } }. Google's APIs:
  // { error: { code: 403, message, status: 'PERMISSION_DENIED' } }. OAuth token endpoints, Google's
  // included: { error: 'invalid_grant', error_description }.
  error?: string | { code?: unknown; message?: unknown; status?: unknown }
  error_description?: unknown
  message?: unknown
}

/** What a failed response says went wrong, read from the error formats Microsoft and Google use */
export async function errorText(res: Response): Promise<string> {
  const text = await res.text().catch(() => '')
  return clip(explain(text) ?? text)
}

function explain(text: string): string | undefined {
  let body: ErrorBody
  try {
    body = JSON.parse(text) as ErrorBody
  } catch {
    // Not JSON, so the raw body says it
    return undefined
  }
  const { error } = body ?? {}
  if (error && typeof error === 'object') {
    const label = typeof error.code === 'string' ? error.code : error.status
    const message = typeof error.message === 'string' ? error.message : ''
    if (typeof label === 'string') return `${label} - ${message}`
    if (message) return message
  }
  if (typeof error === 'string') {
    const description = typeof body.error_description === 'string' ? body.error_description : ''
    return description ? `${error} - ${description}` : error
  }
  if (typeof body?.message === 'string') return body.message
  return undefined
}

const clip = (text: string) =>
  text.length > MAX_LENGTH ? `${text.slice(0, MAX_LENGTH - 1)}…` : text
