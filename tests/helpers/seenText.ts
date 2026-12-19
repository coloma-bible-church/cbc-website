/**
 * An element's text as it's seen: without what's only for screen readers (`.sr-only`), such as the
 * comma the shared dot between details says (src/components/Sermons/Dot.tsx)
 */
export function seenText(element: Element): string {
  const copy = element.cloneNode(true) as Element
  copy.querySelectorAll('.sr-only').forEach((hidden) => hidden.remove())
  return copy.textContent ?? ''
}
