// @vitest-environment node
import { hasRemoteMatch } from 'next/dist/shared/lib/match-remote-pattern'
import { describe, expect, it } from 'vitest'

import nextConfig from '../../next.config'

/** Whether Next's image optimizer would fetch this address, by next.config's remotePatterns */
const allowed = (address: string) =>
  hasRemoteMatch(
    nextConfig.images?.domains ?? [],
    nextConfig.images?.remotePatterns ?? [],
    new URL(address),
  )

describe('remote images', () => {
  it('fetches YouTube thumbnails for the Resources page', () => {
    expect(allowed('https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg')).toBe(true)
  })

  it.each([
    // Only the thumbnails' folder, over https
    'https://i.ytimg.com/an_webp/dQw4w9WgXcQ/mqdefault_6s.webp',
    'https://i.ytimg.com/',
    'http://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    // No other YouTube or Google host
    'https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://www.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://evil.i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    'https://example.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
  ])('refuses %s', (address) => {
    expect(allowed(address)).toBe(false)
  })
})
