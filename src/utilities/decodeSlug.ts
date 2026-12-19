/**
 * A page's slug as its address gives it, decoded for slugs with characters an address escapes
 * ("caf%C3%A9" is "café"). Next.js passes a page's slug both ways, still escaped and already
 * decoded: /sermons/%25 reaches the page as "%25" and as "%". Nothing for one that can't be
 * decoded, such as that lone "%": no page has that address, so it's a plain "not found" rather
 * than an error in the log.
 */
export function decodeSlug(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}
