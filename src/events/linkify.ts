// Finds web addresses in an event's plain-text description so the page can link them.
export type TextPart = { text: string; href?: string }

// An address ends before a quote, straight or curly: the description's own, around or after it
const URL_PATTERN = /https?:\/\/[^\s<>"'“”‘’]+/gi
// Punctuation that ends a sentence rather than an address
const TRAILING = /[.,;:!?)\]}]+$/

export function linkifyText(text: string): TextPart[] {
  const parts: TextPart[] = []
  let last = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    let address = match[0]
    const trailing = TRAILING.exec(address)?.[0] ?? ''
    // Keep a closing bracket that belongs to the address, such as .../Foo_(bar)
    if (trailing.startsWith(')') && address.includes('(')) {
      address = address.slice(0, address.length - trailing.length + 1)
    } else {
      address = address.slice(0, address.length - trailing.length)
    }
    try {
      new URL(address)
    } catch {
      continue
    }
    const start = match.index
    if (start > last) parts.push({ text: text.slice(last, start) })
    parts.push({ text: address, href: address })
    last = start + address.length
  }
  if (last < text.length) parts.push({ text: text.slice(last) })
  return parts
}
