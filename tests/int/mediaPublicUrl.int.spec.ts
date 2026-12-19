// @vitest-environment node
// Where pages load Media's pictures from (src/media/publicUrl.ts)
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { Media as MediaCollection } from '@/collections/Media'
import { mediaPublicOrigin, mediaSrc, mediaSrcSet, publicUrl } from '@/media/publicUrl'
import type { Media } from '@/payload-types'

afterEach(() => vi.unstubAllEnvs())

const BASE = 'https://stexample.blob.core.windows.net/media'
// When the item was last saved, as Payload stores it, and as getMediaUrl puts it on its addresses
const SAVED = '2026-12-15T02:29:50.884Z'
const V = `?${encodeURIComponent(SAVED)}`

const copy = (name: string, width: number, height: number) => ({
  url: `/api/media/file/${name}`,
  width,
  height,
  mimeType: 'image/webp',
  filename: name,
})
// A photo with every copy Payload makes (src/collections/Media.ts)
const photo: Pick<Media, 'url' | 'updatedAt' | 'width' | 'height' | 'sizes'> = {
  url: '/api/media/file/church.webp',
  updatedAt: SAVED,
  width: 2400,
  height: 1600,
  sizes: {
    thumbnail: copy('church-300x200.webp', 300, 200),
    square: copy('church-500x500.webp', 500, 500),
    small: copy('church-600x400.webp', 600, 400),
    medium: copy('church-900x600.webp', 900, 600),
    w1200: copy('church-1200x800.webp', 1200, 800),
    large: copy('church-1400x933.webp', 1400, 933),
    w1600: copy('church-1600x1067.webp', 1600, 1067),
    xlarge: copy('church-1920x1280.webp', 1920, 1280),
    og: copy('church-1200x630.webp', 1200, 630),
  },
}
// None wider than the picture: a bulletin's preview, 800 pixels wide
const none = { url: null, width: null, height: null, mimeType: null, filename: null }
const preview: typeof photo = {
  url: '/api/media/file/2026-12-13-bulletin-preview.webp',
  updatedAt: SAVED,
  width: 800,
  height: 618,
  sizes: {
    thumbnail: copy('2026-12-13-bulletin-preview-300x232.webp', 300, 232),
    square: copy('2026-12-13-bulletin-preview-500x500.webp', 500, 500),
    small: copy('2026-12-13-bulletin-preview-600x464.webp', 600, 464),
    medium: none,
    w1200: none,
    large: none,
    w1600: none,
    xlarge: none,
    og: none,
  },
}

describe('with MEDIA_PUBLIC_URL', () => {
  beforeEach(() => vi.stubEnv('MEDIA_PUBLIC_URL', BASE))

  it('gives a Media file its address in storage, with its version', () => {
    expect(publicUrl(`/api/media/file/church.webp${V}`)).toBe(`${BASE}/church.webp${V}`)
    expect(publicUrl('/api/media/file/church.webp')).toBe(`${BASE}/church.webp`)
    expect(mediaSrc(photo)).toBe(`${BASE}/church.webp${V}`)
  })

  it('keeps the name as Payload encoded it, as the blob’s address needs', () => {
    expect(publicUrl(`/api/media/file/Easter%20service%2C%202026.webp${V}`)).toBe(
      `${BASE}/Easter%20service%2C%202026.webp${V}`,
    )
  })

  it('takes the setting with a trailing slash or space', () => {
    vi.stubEnv('MEDIA_PUBLIC_URL', ` ${BASE}/ `)
    expect(publicUrl('/api/media/file/church.webp')).toBe(`${BASE}/church.webp`)
  })

  it('names its origin, for the page to connect to early', () => {
    expect(mediaPublicOrigin()).toBe('https://stexample.blob.core.windows.net')
  })

  it.each([
    // Another collection's files, and the site's own address for a bulletin's PDF
    '/api/bulletins/file/2026-12-13-bulletin.pdf?prefix=bulletins',
    '/bulletins/2026-12-13.pdf',
    // A file in a folder of the container, which Media keeps none in
    '/api/media/file/photo.webp?prefix=elsewhere',
    // Not one file's address
    '/api/media/file/',
    '/api/media/file/a/b.webp',
    'https://example.com/api/media/file/photo.webp',
    // Built-in photos and YouTube's thumbnails
    '/_next/static/media/church.0a1b2c.jpg',
    'https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg',
  ])('leaves %s as it is', (address) => {
    expect(publicUrl(address)).toBe(address)
  })

  it('lists Payload’s copies of the same shape and the picture itself, each at its width', () => {
    expect(mediaSrcSet(photo)).toBe(
      [
        `${BASE}/church-300x200.webp${V} 300w`,
        `${BASE}/church-600x400.webp${V} 600w`,
        `${BASE}/church-900x600.webp${V} 900w`,
        `${BASE}/church-1200x800.webp${V} 1200w`,
        `${BASE}/church-1400x933.webp${V} 1400w`,
        `${BASE}/church-1600x1067.webp${V} 1600w`,
        `${BASE}/church-1920x1280.webp${V} 1920w`,
        `${BASE}/church.webp${V} 2400w`,
      ].join(', '),
    )
  })

  it('lists only the copies there are: a bulletin’s preview has the 300 and 600 and itself', () => {
    expect(mediaSrcSet(preview)).toBe(
      [
        `${BASE}/2026-12-13-bulletin-preview-300x232.webp${V} 300w`,
        `${BASE}/2026-12-13-bulletin-preview-600x464.webp${V} 600w`,
        `${BASE}/2026-12-13-bulletin-preview.webp${V} 800w`,
      ].join(', '),
    )
  })
})

describe('without MEDIA_PUBLIC_URL', () => {
  it.each([
    ['unset', undefined],
    ['empty', ''],
    ['blank', '   '],
    ['not an address', 'stexample/media'],
    ['not the web', 'ftp://stexample.blob.core.windows.net/media'],
  ])('keeps the site’s own addresses when it’s %s', (_, value) => {
    if (value !== undefined) vi.stubEnv('MEDIA_PUBLIC_URL', value)
    expect(publicUrl(`/api/media/file/church.webp${V}`)).toBe(`/api/media/file/church.webp${V}`)
    expect(mediaSrc(photo)).toBe(`/api/media/file/church.webp${V}`)
    expect(mediaPublicOrigin()).toBeUndefined()
  })

  it('lists the same copies at the site’s own addresses, with their version', () => {
    expect(mediaSrcSet(preview)).toBe(
      [
        `/api/media/file/2026-12-13-bulletin-preview-300x232.webp${V} 300w`,
        `/api/media/file/2026-12-13-bulletin-preview-600x464.webp${V} 600w`,
        `/api/media/file/2026-12-13-bulletin-preview.webp${V} 800w`,
      ].join(', '),
    )
  })
})

describe('mediaSrcSet', () => {
  it('never offers the square or sharing crop, which show only part of the picture', () => {
    const srcSet = mediaSrcSet(photo)
    expect(srcSet).not.toContain('500x500')
    expect(srcSet).not.toContain('1200x630')
  })

  it('lists one width once, the copy before the picture', () => {
    const exact = {
      ...photo,
      width: 1920,
      sizes: { ...photo.sizes, xlarge: copy('church-1920x1280.webp', 1920, 1280) },
    }
    const srcSet = mediaSrcSet(exact)
    expect(srcSet.match(/ 1920w/g)).toHaveLength(1)
    expect(srcSet).toContain(`/api/media/file/church-1920x1280.webp${V} 1920w`)
  })

  it('leaves out the copies narrower than minWidth, never the picture itself', () => {
    // A bulletin's preview, a page of text, offers its 600 copy and itself
    expect(mediaSrcSet(preview, { minWidth: 600 })).toBe(
      [
        `/api/media/file/2026-12-13-bulletin-preview-600x464.webp${V} 600w`,
        `/api/media/file/2026-12-13-bulletin-preview.webp${V} 800w`,
      ].join(', '),
    )
    expect(mediaSrcSet(photo, { minWidth: 900 })).toBe(
      [
        `/api/media/file/church-900x600.webp${V} 900w`,
        `/api/media/file/church-1200x800.webp${V} 1200w`,
        `/api/media/file/church-1400x933.webp${V} 1400w`,
        `/api/media/file/church-1600x1067.webp${V} 1600w`,
        `/api/media/file/church-1920x1280.webp${V} 1920w`,
        `/api/media/file/church.webp${V} 2400w`,
      ].join(', '),
    )
    // The picture stays, however narrow
    expect(mediaSrcSet(preview, { minWidth: 1000 })).toBe(
      `/api/media/file/2026-12-13-bulletin-preview.webp${V} 800w`,
    )
  })

  it('lists the copies a photo stored before the 1200 and 1600 copies has, until it gets them', () => {
    const older = { ...photo, sizes: { ...photo.sizes, w1200: none, w1600: none } }
    expect(mediaSrcSet(older)).toBe(
      [
        `/api/media/file/church-300x200.webp${V} 300w`,
        `/api/media/file/church-600x400.webp${V} 600w`,
        `/api/media/file/church-900x600.webp${V} 900w`,
        `/api/media/file/church-1400x933.webp${V} 1400w`,
        `/api/media/file/church-1920x1280.webp${V} 1920w`,
        `/api/media/file/church.webp${V} 2400w`,
      ].join(', '),
    )
  })

  it('offers every copy Media makes that keeps the picture’s shape', () => {
    // A copy added to Media's sizes fails here until the photo above has it and mediaSrcSet lists it
    const { upload } = MediaCollection
    const sizes = typeof upload === 'object' ? (upload.imageSizes ?? []) : []
    const sameShape = sizes.filter((size) => !size.height).map((size) => size.name)
    expect(sameShape).toContain('w1200')
    expect(sameShape).toContain('w1600')
    const srcSet = mediaSrcSet(photo)
    for (const name of sameShape) {
      const file = photo.sizes?.[name as keyof NonNullable<typeof photo.sizes>]
      expect(file?.filename, name).toBeTruthy()
      expect(srcSet).toContain(`/api/media/file/${file?.filename}${V} ${file?.width}w`)
    }
  })

  it('lists the picture alone when Payload made no copies, and nothing without a file', () => {
    expect(mediaSrcSet({ ...photo, sizes: undefined })).toBe(
      `/api/media/file/church.webp${V} 2400w`,
    )
    expect(mediaSrcSet({ ...photo, url: null, sizes: undefined })).toBe('')
    expect(mediaSrc({ url: null, updatedAt: SAVED })).toBe('')
  })
})
