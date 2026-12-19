import { describe, expect, it } from 'vitest'
import { findBritishSpellings } from '../../scripts/check-american-english.mjs'

// The British spellings are built from parts so this file passes its own check.
const join = (...parts: string[]) => parts.join('')
const british = join('col', 'our')
const cancelled = join('cancel', 'led')

describe('check-american-english', () => {
  it('catches a British spelling, in prose and inside an identifier', () => {
    expect(findBritishSpellings(`The ${british} is red`, 'a.md')).toEqual([
      { line: 1, word: british, suggestion: 'color' },
    ])
    expect(findBritishSpellings(`const ${british}Map = 1`, 'a.ts')).toHaveLength(1)
  })

  it('passes American spellings', () => {
    expect(findBritishSpellings('The color is red; we organize and analyze it', 'a.md')).toEqual([])
  })

  it('does not flag American plurals such as analyses, or American -ise words', () => {
    const text =
      'The analyses and catalyses show a precise promise to exercise, advertise and raise funds, ' +
      'turned clockwise or counterclockwise'
    expect(findBritishSpellings(text, 'a.md')).toEqual([])
  })

  it('catches -ise, -yse and -our words by rule, not by list', () => {
    const words = [
      [join('savi', 'our'), 'savior'],
      [join('bapt', 'ised'), 'baptized'],
      [join('evangel', 'ise'), 'evangelize'],
      [join('colon', 'isation'), 'colonization'],
      [join('anal', 'yse'), 'analyze'],
    ]
    for (const [word, suggestion] of words) {
      expect(findBritishSpellings(`We ${word} it`, 'a.md')).toEqual([{ line: 1, word, suggestion }])
    }
  })

  it("passes GitHub Actions' own spelling in a workflow, but not in its comments", () => {
    const file = '.github/workflows/deploy.yml'
    expect(findBritishSpellings(`if: failure() || ${cancelled}()`, file)).toEqual([])
    expect(findBritishSpellings(`# A ${cancelled} deploy`, file)).toHaveLength(1)
    expect(findBritishSpellings(`if: failure() || ${cancelled}()`, 'docs/a.md')).toHaveLength(1)
  })

  it('checks the rest of an allowlisted line, and allows the quoted API value anywhere', () => {
    expect(
      findBritishSpellings(`if: ${cancelled}() # ${british}`, '.github/workflows/deploy.yml'),
    ).toHaveLength(1)
    expect(findBritishSpellings(`if (state === '${cancelled}') return`, 'src/a.ts')).toEqual([])
  })

  it('flags day-first dates and the British percent, but not RFC 822 dates', () => {
    expect(findBritishSpellings('Held on 11 December 2026', 'a.md')).toHaveLength(1)
    expect(findBritishSpellings('Held on 30th October', 'a.md')).toHaveLength(1)
    expect(findBritishSpellings('Held on December 11, 2026', 'a.md')).toEqual([])
    expect(findBritishSpellings('pubDate: Fri, 01 Mar 2024 10:00:00 GMT', 'a.ts')).toEqual([])
    expect(findBritishSpellings(`Up 5 ${join('per', ' ', 'cent')}`, 'a.md')).toHaveLength(1)
  })
})
