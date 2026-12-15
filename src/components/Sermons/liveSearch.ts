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
  // The address last asked for, so the same one isn't asked for twice
  let sent = current
  // An address asked for that hasn't been shown yet
  let waiting: string | undefined

  const send = (address: string) => {
    if (address === sent) return
    sent = address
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
      sent = address
      waiting = address
    },
    shown(shownNow) {
      if (waiting !== undefined) {
        if (shownNow === waiting) waiting = undefined
        return false
      }
      if (timer) return false
      sent = shownNow
      return true
    },
    settled() {
      waiting = undefined
    },
    dispose: stop,
  }
}
