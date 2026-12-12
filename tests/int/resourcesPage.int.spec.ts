// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

import { ResourcesPage } from '@/ResourcesPage/config'
import {
  toResourcesBulletins,
  toResourcesContent,
  toResourcesHymns,
  withResourcesDefaults,
} from '@/ResourcesPage/data'
import { RESOURCES_DEFAULTS } from '@/ResourcesPage/defaults'
import { PHOTO_CREDITS } from '@/ResourcesPage/images/credits'
import { youtubeEmbedUrl, youtubeThumbnailUrl } from '@/ResourcesPage/youtube'

const image = { src: '/hero.jpg', width: 2400, height: 1600 }

describe('the Resources page global', () => {
  it('is the resources-page global with drafts and four tabs', () => {
    expect(ResourcesPage.slug).toBe('resources-page')
    expect(ResourcesPage.versions).toMatchObject({ drafts: { autosave: { interval: 100 } } })
    const tabs = ResourcesPage.fields[0]
    if (tabs.type !== 'tabs') throw new Error('expected tabs')
    expect(tabs.tabs.map((tab) => ('name' in tab ? tab.name : ''))).toEqual([
      'hero',
      'hymns',
      'bulletins',
      'meta',
    ])
  })

  it('lets visitors read only what is published', () => {
    const read = ResourcesPage.access!.read as (args: unknown) => unknown
    expect(read({ req: { user: { id: 1 } } })).toBe(true)
    expect(read({ req: { user: null } })).toEqual({ _status: { equals: 'published' } })
  })

  it('starts with the agreed words', () => {
    expect(RESOURCES_DEFAULTS).toEqual({
      hero: { heading: 'Resources' },
      hymns: { heading: 'New Hymns' },
      bulletins: { heading: 'Latest Bulletins' },
    })
  })

  it('gives the defaults whole until it was ever saved, and what was saved as it is', () => {
    expect(withResourcesDefaults({})).toBe(withResourcesDefaults(null))
    expect(withResourcesDefaults({}).hero).toEqual({ heading: 'Resources' })
    const saved = withResourcesDefaults({
      updatedAt: '2026-12-12T00:00:00.000Z',
      hero: { heading: 'Helps' },
      hymns: { heading: 'Songs' },
      bulletins: { heading: 'Papers' },
    } as never)
    expect(saved.hero.heading).toBe('Helps')
  })
})

describe('what the page shows', () => {
  it('turns hymns into a video only for a YouTube link', () => {
    const result = toResourcesHymns([
      { id: 1, title: 'A', youtubeUrl: 'https://youtu.be/dQw4w9WgXcQ' },
      { id: 2, title: 'B', youtubeUrl: 'https://example.com/x' },
      { id: 3, title: 'C', youtubeUrl: null },
    ])
    expect(result[0].video).toEqual({
      id: 'dQw4w9WgXcQ',
      url: 'https://youtu.be/dQw4w9WgXcQ',
      thumbnailUrl: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    })
    expect(result[1]).toEqual({ title: 'B' })
    expect(result[2]).toEqual({ title: 'C' })
  })

  it('links bulletins to their PDFs, leaving out one without', () => {
    const base = { id: 1, sunday: '2026-12-13', filesize: null }
    expect(
      toResourcesBulletins([
        { ...base, title: 'Sunday, December 13, 2026', url: '/api/bulletins/file/a.pdf' },
        { ...base, id: 2, title: 'Sunday, December 6, 2026', url: '' },
      ]),
    ).toEqual([{ title: 'Sunday, December 13, 2026', href: '/api/bulletins/file/a.pdf' }])
  })

  it('uses the built-in photo unless one was chosen', () => {
    const content = toResourcesContent({
      page: withResourcesDefaults(null),
      hymns: [],
      bulletins: [],
      photos: { hero: { image, alt: '' } },
    })
    expect(content.hero.photo.image).toBe(image)
    expect(content.hymns.heading).toBe('New Hymns')
  })
})

describe('YouTube addresses', () => {
  it('only builds addresses from a well-formed id', () => {
    expect(youtubeThumbnailUrl('dQw4w9WgXcQ')).toBe(
      'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
    )
    expect(youtubeThumbnailUrl('../../x')).toBeNull()
    expect(youtubeEmbedUrl('dQw4w9WgXcQ')).toMatch(
      /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ\?/,
    )
    expect(youtubeEmbedUrl('short')).toBeNull()
  })
})

describe('Resources page photos', () => {
  const dir = path.resolve(process.cwd(), 'src/ResourcesPage/images')
  const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

  it('has a complete credit for every photo, and none for a missing one', () => {
    expect(Object.keys(PHOTO_CREDITS).sort()).toEqual([...files].sort())
    for (const file of files) {
      const credit = (
        PHOTO_CREDITS as Record<string, (typeof PHOTO_CREDITS)[keyof typeof PHOTO_CREDITS]>
      )[file]
      expect(credit.photographer).not.toBe('')
      expect(credit.pageUrl).toMatch(/^https:\/\/www\.pexels\.com\/photo\//)
      expect(credit.license).toBe('Pexels License')
      expect(credit.downloaded).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    }
  })
})

describe('the route', () => {
  it('exists, and so does the page its button goes to', () => {
    expect(existsSync(path.resolve(process.cwd(), 'src/app/(frontend)/resources/page.tsx'))).toBe(
      true,
    )
    expect(existsSync(path.resolve(process.cwd(), 'src/app/(frontend)/bulletins/page.tsx'))).toBe(
      true,
    )
    expect(
      readFileSync(path.resolve(process.cwd(), 'src/app/(frontend)/resources/page.tsx'), 'utf8'),
    ).toContain('Resources | Coloma Bible Church')
  })
})
