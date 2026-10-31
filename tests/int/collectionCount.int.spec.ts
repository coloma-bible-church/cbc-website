// @vitest-environment node
import { readFileSync } from 'fs'
import type { SanitizedConfig } from 'payload'
import { beforeAll, describe, expect, it } from 'vitest'

// Cosmos DB lets at most this many collections share the database's throughput
const SHARED = 25

/**
 * A slug as Mongoose names its MongoDB collection, for the slugs this site has: "media" and one
 * ending in "s" stay as they are, "ch" gains "es", a consonant and "y" becomes "ies", anything
 * else gains an "s". Mongoose knows more rules than these; check a new kind of name in a local
 * MongoDB.
 */
const mongoName = (slug: string) => {
  if (slug === 'media' || slug.endsWith('s')) return slug
  if (slug.endsWith('ch')) return `${slug}es`
  if (/[^aeiou]y$/.test(slug)) return `${slug.slice(0, -1)}ies`
  return `${slug}s`
}

let config: SanitizedConfig

// Loading the config can take longer than a test's 5 seconds while other test files run
beforeAll(async () => {
  config = await (await import('@/payload.config')).default
})

describe('room in Cosmos DB', () => {
  it('has throughput for every collection past the 25 that share, made before the site starts', () => {
    // What Payload makes in MongoDB: each collection, the versions of each collection or global
    // that has them, and one collection for all the globals
    const collections = [
      ...config.collections.flatMap((c) =>
        c.versions ? [mongoName(c.slug), `_${c.slug}_versions`] : [mongoName(c.slug)],
      ),
      ...(config.globals.length ? ['globals'] : []),
      ...config.globals.filter((g) => g.versions).map((g) => `_${g.slug}_versions`),
    ]

    const bicep = readFileSync('main.bicep', 'utf8')
    const dedicated = Number(/^var dedicatedCollections = (\d+)$/m.exec(bicep)?.[1])
    const script = readFileSync('scripts/dedicated-collections.sh', 'utf8')
    const listed = /^collections=\(([^)]*)\)$/m.exec(script)?.[1].trim().split(/\s+/) ?? []

    // See "Adding a collection" in docs/OPERATIONS.md
    expect(collections).toHaveLength(SHARED + dedicated)
    expect(listed).toHaveLength(dedicated)
    expect(collections).toEqual(expect.arrayContaining(listed))
  })
})
