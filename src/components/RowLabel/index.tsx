'use client'
import { useRowLabel } from '@payloadcms/ui'

import type { RowLabelOptions } from './config'

/** The row's value at a dotted path ("link.label"), if it's words */
function wordsAt(data: unknown, path: string): string {
  let value = data
  for (const key of path.split('.')) {
    value = value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined
  }
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * The label on each row of a list in the admin, so folded rows still say which is which: the
 * row's own words (`from`), or, until it has some, the `noun` and its number ("Point 3").
 * `numbered` keeps the number in front of the words too ("Button 1: Plan a Visit"). Configs name
 * it with rowLabel (./config).
 */
export const RowLabel: React.FC<RowLabelOptions> = ({ from, noun, numbered = false }) => {
  const { data, rowNumber } = useRowLabel<unknown>()
  const words = wordsAt(data, from)
  const name = rowNumber !== undefined ? `${noun} ${rowNumber + 1}` : noun
  return <div>{words ? (numbered ? `${name}: ${words}` : words) : name}</div>
}
