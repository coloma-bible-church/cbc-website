import { beforeEach, describe, expect, it, vi } from 'vitest'

// Next.js' data cache, as each test's code hands it its key
const nextCache = vi.hoisted(() => ({ keys: [] as string[][] }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown, keyParts: string[]) => {
    nextCache.keys.push(keyParts)
    return fn
  },
}))

// The globals' reads never reach Payload here, and src/utilities/getGlobals.ts imports Payload's
// config only for a read (payloadClient), so a page's module can load before the database is chosen
vi.mock('@payload-config', () => {
  throw new Error('Payload’s config was imported before a read needed it')
})

// React's per-render cache, as each cached function is handed to it
const react = vi.hoisted(() => ({ cache: vi.fn((fn: unknown) => fn) }))
vi.mock('react', async (original) => ({
  ...(await original<typeof import('react')>()),
  cache: react.cache,
}))

describe('the data cache, kept apart for each build', () => {
  beforeEach(() => {
    vi.resetModules()
    nextCache.keys.length = 0
  })

  it('puts the build’s id in front of every key', async () => {
    vi.stubEnv('CACHE_GENERATION', 'abc123def456-mjx2k1')
    const { cached } = await import('@/utilities/cache')
    cached(async () => 1, ['site-settings'], { tags: ['global_site-settings'] })
    cached(async () => 2, undefined, {})
    expect(nextCache.keys).toEqual([
      ['abc123def456-mjx2k1', 'site-settings'],
      ['abc123def456-mjx2k1'],
    ])
    vi.unstubAllEnvs()
  })

  it('gives two builds different keys for the same cached function', async () => {
    const keyFor = async (generation: string) => {
      vi.resetModules()
      vi.stubEnv('CACHE_GENERATION', generation)
      const { cached } = await import('@/utilities/cache')
      cached(async () => 1, ['site-settings'])
      vi.unstubAllEnvs()
      return nextCache.keys.at(-1)
    }
    expect(await keyFor('old-build')).not.toEqual(await keyFor('new-build'))
  })

  it('reads each cached function once per render, as a page, its metadata, header and footer all may', async () => {
    const { cached } = await import('@/utilities/cache')
    const read = async (slug: string) => slug
    react.cache.mockClear()
    const settings = cached(read, ['site-settings'])
    // The data cache's function (here, the function itself) goes through React's cache
    expect(react.cache).toHaveBeenCalledTimes(1)
    expect(react.cache).toHaveBeenCalledWith(read)
    await expect(settings('site-settings')).resolves.toBe('site-settings')
  })

  it('gives each global one cached function, so the header, footer and page share its read', async () => {
    const { getCachedGlobal } = await import('@/utilities/getGlobals')
    react.cache.mockClear()
    const settings = getCachedGlobal('site-settings', 0)
    expect(getCachedGlobal('site-settings', 0)).toBe(settings)
    expect(getCachedGlobal('site-settings')).toBe(settings)
    expect(getCachedGlobal('footer', 0)).not.toBe(settings)
    expect(react.cache).toHaveBeenCalledTimes(2)
  })

  it('keeps each depth of a global apart in the data cache, whose key is otherwise the same', async () => {
    const { getCachedGlobal } = await import('@/utilities/getGlobals')
    getCachedGlobal('site-settings', 0)
    getCachedGlobal('site-settings', 1)
    getCachedGlobal('footer')
    // After the build's id
    expect(nextCache.keys.map((key) => key.slice(1))).toEqual([
      ['site-settings', 'depth-0'],
      ['site-settings', 'depth-1'],
      ['footer', 'depth-0'],
    ])
  })

  it('is "dev" outside a build', async () => {
    vi.stubEnv('CACHE_GENERATION', '')
    const { CACHE_GENERATION } = await import('@/utilities/cache')
    expect(CACHE_GENERATION).toBe('dev')
    vi.unstubAllEnvs()
  })
})
