/**
 * What an address searches for: its fields without the empty ones, in a fixed order, the search
 * text's spaces collapsed, and without the page (an update always goes back to the first page).
 * Two addresses with the same key give the same results, whatever order the fields are in.
 */
export function searchKey(address: string): string {
  const params = new URL(address, 'http://localhost').searchParams
  const entries: [string, string][] = []
  for (const [name, value] of params) {
    const text = (name === 'q' ? value.replace(/\s+/g, ' ') : value).trim()
    if (text && name !== 'page') entries.push([name, text])
  }
  entries.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
  return entries.map(([name, value]) => `${name}=${value}`).join('&')
}

/** How long the search box waits after the last keystroke before the results update */
export const LIVE_SEARCH_DELAY = 350

export type LiveSearch = {
  /**
   * The form changed. `address` reads the form's address when the update runs, so the latest
   * typing always wins. Typing waits for a pause; any other field updates at once. A form whose
   * address hasn't changed (a space typed in an empty box) sends nothing.
   */
  change(address: () => string, immediate: boolean): void
  /** Updates now (the Search or Clear button, or Enter), dropping a wait that's still going */
  flush(address: string): void
  /** The form was sent some other way (its Search button): drops a wait and counts it as asked for */
  adopt(address: string): void
  /**
   * The page now shows `current`. Returns whether the fields should be reset to it: they should
   * when the change came from outside (Back, Forward, a link), but not while this search's own
   * update is on its way or the visitor has typed since, as a late answer to an earlier update
   * mustn't overwrite what's in the form.
   */
  shown(current: string): boolean
  /** The visitor went Back or Forward: drops a wait and anything on its way, so the fields follow */
  reset(): void
  /** Nothing is on its way any more, whether or not it arrived (a failed update) */
  settled(): void
  dispose(): void
}

/**
 * The timing of a search that updates as you type. Kept apart from the form so it can be tested
 * with fake timers.
 */
export function createLiveSearch({
  current,
  delay = LIVE_SEARCH_DELAY,
  navigate,
}: {
  /** The address the page starts on */
  current: string
  delay?: number
  navigate: (address: string) => void
}): LiveSearch {
  let timer: ReturnType<typeof setTimeout> | undefined
  // The search last asked for, so the same one isn't asked for twice
  let sent = searchKey(current)
  // An address asked for that hasn't been shown yet
  let waiting: string | undefined

  const send = (address: string) => {
    const key = searchKey(address)
    if (key === sent) return
    sent = key
    waiting = address
    navigate(address)
  }
  const stop = () => {
    clearTimeout(timer)
    timer = undefined
  }

  return {
    change(address, immediate) {
      stop()
      if (immediate) send(address())
      else
        timer = setTimeout(() => {
          timer = undefined
          send(address())
        }, delay)
    },
    flush(address) {
      stop()
      send(address)
    },
    adopt(address) {
      stop()
      sent = searchKey(address)
      waiting = address
    },
    shown(shownNow) {
      if (waiting !== undefined) {
        if (shownNow === waiting) waiting = undefined
        return false
      }
      if (timer) return false
      sent = searchKey(shownNow)
      return true
    },
    reset() {
      stop()
      waiting = undefined
    },
    settled() {
      waiting = undefined
    },
    dispose: stop,
  }
}
