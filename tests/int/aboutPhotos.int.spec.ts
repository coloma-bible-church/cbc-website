import { readdirSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import { ABOUT_PHOTO_CREDITS } from '@/AboutPage/images/credits'

const dir = path.resolve(process.cwd(), 'src/AboutPage/images')
const files = readdirSync(dir).filter((f) => /\.(jpe?g|png|webp)$/i.test(f))

describe('About page photos', () => {
  it('has at least one photo', () => {
    expect(files.length).toBeGreaterThan(0)
  })

  it.each(files)('%s has a complete credit', (file) => {
    const credit = (
      ABOUT_PHOTO_CREDITS as Record<
        string,
        (typeof ABOUT_PHOTO_CREDITS)[keyof typeof ABOUT_PHOTO_CREDITS]
      >
    )[file]
    expect(credit).toBeDefined()
    expect(credit.photographer).not.toBe('')
    expect(credit.pageUrl).toMatch(/^https:\/\/www\.pexels\.com\/photo\//)
    expect(credit.license).toBe('Pexels License')
    expect(credit.downloaded).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('has no credit for a missing file', () => {
    expect(Object.keys(ABOUT_PHOTO_CREDITS).sort()).toEqual([...files].sort())
  })
})
