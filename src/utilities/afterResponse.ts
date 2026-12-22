import { after } from 'next/server'

/**
 * Runs `task` once the request has been answered, so it never slows the save or the snapshot.
 * Returns false, doing nothing, outside a request (a script, the tests): the caller decides what
 * to do then.
 */
export function afterResponse(task: () => Promise<unknown>): boolean {
  try {
    after(task)
    return true
  } catch {
    return false
  }
}
