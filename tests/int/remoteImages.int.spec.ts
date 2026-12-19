// @vitest-environment node
import { hasLocalMatch } from 'next/dist/shared/lib/match-local-pattern'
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

describe('Media’s files', () => {
  // Pages show them as Payload stored them (src/media/publicUrl.ts): resizing one took 1.6 to 10
  // seconds of the server's one core whenever the optimizer's cache was empty
  it.each([
    '/api/media/file/church.webp',
    '/api/media/file/church.webp?2026-12-15T02%3A29%3A50.884Z',
    '/api/bulletins/file/2026-12-13-bulletin.pdf',
  ])('are never resized by the optimizer from %s', (address) => {
    // Next.js adds its own built-in photos' folders to these when it loads the config
    expect(hasLocalMatch(nextConfig.images?.localPatterns, address)).toBe(false)
  })

  it.each([
    'http://localhost:3000/api/media/file/church.webp',
    'https://colomabible.org/api/media/file/church.webp',
    'https://stexample.blob.core.windows.net/media/church.webp',
  ])('nor fetched from %s', (address) => {
    expect(allowed(address)).toBe(false)
  })
})
