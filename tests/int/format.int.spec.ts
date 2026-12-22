import { describe, expect, it } from 'vitest'

import * as sermonFormat from '@/components/Sermons/format'
import { normalizeSearchText } from '@/sermons/searchText'
import { countOf, formatFileSize, formatMinutes, summarize } from '@/utilities/format'

describe('countOf', () => {
  it('writes a count with its noun, singular only for one', () => {
    expect(countOf(1, 'sermon')).toBe('1 sermon')
    expect(countOf(2, 'sermon')).toBe('2 sermons')
    expect(countOf(0, 'event')).toBe('0 events')
    expect(countOf(1, 'possible duplicate')).toBe('1 possible duplicate')
    expect(countOf(3, 'other event')).toBe('3 other events')
  })

  it('takes a plural that isn’t the noun and an s', () => {
    expect(countOf(1, 'address', 'addresses')).toBe('1 address')
    expect(countOf(2, 'address', 'addresses')).toBe('2 addresses')
    expect(countOf(4, 'series', 'series')).toBe('4 series')
  })
})

describe('formatMinutes', () => {
  it('writes hours and minutes, leaving out 0 minutes', () => {
    expect(formatMinutes(59)).toBe('59 min')
    expect(formatMinutes(60)).toBe('1 hr')
    expect(formatMinutes(65)).toBe('1 hr 5 min')
    expect(formatMinutes(120)).toBe('2 hr')
  })
})

describe('formatFileSize', () => {
  it('writes a size in KB under a megabyte, otherwise in MB', () => {
    expect(formatFileSize(undefined)).toBeUndefined()
    expect(formatFileSize(0)).toBeUndefined()
    expect(formatFileSize(120)).toBe('1 KB')
    expect(formatFileSize(245_600)).toBe('246 KB')
    expect(formatFileSize(42_400_000)).toBe('42 MB')
  })
})

describe('summarize', () => {
  it('flattens the text and cuts it at a word boundary', () => {
    expect(summarize('  Grace\n\nand   peace ')).toBe('Grace and peace')
    expect(summarize('The grace of the Lord Jesus Christ be with you all', 20)).toBe(
      'The grace of the…',
    )
  })
})

describe('the sermon module', () => {
  it('still gives the general formatters, for the files that import them from there', () => {
    expect(sermonFormat.formatFileSize).toBe(formatFileSize)
    expect(sermonFormat.summarize).toBe(summarize)
  })
})

describe('normalizeSearchText', () => {
  it('lowercases, drops accents and straightens quotes, as the stored search text is', () => {
    expect(normalizeSearchText('  Café “Hope”\n and God’s   GRACE ')).toBe(
      'cafe "hope" and god\'s grace',
    )
  })
})
