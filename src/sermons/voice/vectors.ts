/** Voiceprints as numbers: comparing them, and keeping them compactly as text */

export const dot = (a: Float32Array, b: Float32Array) => {
  let sum = 0
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i]
  return sum
}

/** The same direction, at length 1, so the dot product of two is their cosine similarity */
export function unit(v: Float32Array): Float32Array {
  const length = Math.sqrt(dot(v, v))
  return length > 0 ? v.map((x) => x / length) : v
}

/** The average direction of several voiceprints */
export function meanOf(vectors: Float32Array[]): Float32Array {
  const sum = new Float32Array(vectors[0]?.length ?? 0)
  for (const v of vectors) for (let i = 0; i < v.length; i++) sum[i] += v[i]
  return unit(sum)
}

/** Float32 numbers as base64: exact, and a quarter the size of JSON numbers */
export function toBase64(vectors: Float32Array[]): string {
  const all = new Float32Array(vectors.reduce((n, v) => n + v.length, 0))
  let at = 0
  for (const v of vectors) {
    all.set(v, at)
    at += v.length
  }
  return Buffer.from(all.buffer, all.byteOffset, all.byteLength).toString('base64')
}

/** toBase64's text back as vectors of `size` numbers; nothing if it isn't a whole number of them */
export function fromBase64(text: string | null | undefined, size: number): Float32Array[] {
  if (!text) return []
  const bytes = Buffer.from(text, 'base64')
  if (bytes.byteLength === 0 || bytes.byteLength % (size * 4) !== 0) return []
  const all = new Float32Array(
    bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength),
  )
  const vectors: Float32Array[] = []
  for (let at = 0; at < all.length; at += size) vectors.push(all.slice(at, at + size))
  return vectors
}
