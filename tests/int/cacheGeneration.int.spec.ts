import { beforeEach, describe, expect, it, vi } from 'vitest'

// Next.js' data cache, as each test's code hands it its key
const nextCache = vi.hoisted(() => ({ keys: [] as string[][] }))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown, keyParts: string[]) => {
    nextCache.keys.push(keyParts)
    return fn
  },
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

  it('is "dev" outside a build', async () => {
    vi.stubEnv('CACHE_GENERATION', '')
    const { CACHE_GENERATION } = await import('@/utilities/cache')
    expect(CACHE_GENERATION).toBe('dev')
    vi.unstubAllEnvs()
  })
})
