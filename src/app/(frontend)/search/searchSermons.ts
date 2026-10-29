import type { Payload } from 'payload'

import { normalizeSearchText } from '@/collections/Sermons/hooks/deriveSermonFields'
import {
  findSermons,
  getSermonFacets,
  parseSermonQuery,
  type SermonFacets,
  type SermonQuery,
  type SermonResults,
} from '@/sermons/queries'

// The site search shows the best few of each; the sermon list has the rest
export const SEARCH_SERMON_LIMIT = 5
export const SEARCH_NAME_LIMIT = 10

export type SermonSearch = {
  query: SermonQuery
  sermons: SermonResults
  speakers: SermonFacets['speakers']
  series: SermonFacets['series']
}

// Lowercase and without accents or apostrophes, split at anything else but letters and digits:
// "O’Brien" is "obrien", "Mary-Jane" is "mary jane"
const wordsOf = (text: string) =>
  normalizeSearchText(text)
    .replace(/'/g, '')
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)

/** Whether each word searched for starts a word of the name: "smi" finds "John Smith" */
export function nameMatches(name: string, words: string[]): boolean {
  const nameWords = wordsOf(name)
  return words.every((word) => nameWords.some((nameWord) => nameWord.startsWith(word)))
}

/**
 * The published sermons, speakers and series that a site search finds, or null for none. Sermons
 * are found as the sermon list's search finds them, by words or a Bible passage. Speakers and
 * series are matched by name from the cached filter choices, which are few, rather than by a query
 * of their own. Searches are endless, so none of this is cached.
 */
export async function searchSermons(payload: Payload, q: string): Promise<SermonSearch | null> {
  const query = parseSermonQuery({ q })
  // Without words or a passage (punctuation, say) the sermon search would list every sermon
  if (!query.text && !query.reference) return null

  // A passage such as "John 3:16" has no words to look for in names
  const words = query.text ? wordsOf(query.text) : []
  const [sermons, facets] = await Promise.all([
    findSermons(payload, query, {}, SEARCH_SERMON_LIMIT),
    words.length ? getSermonFacets() : null,
  ])
  const speakers = (facets?.speakers ?? [])
    .filter((speaker) => nameMatches(speaker.name, words))
    .slice(0, SEARCH_NAME_LIMIT)
  const series = (facets?.series ?? [])
    .filter((item) => nameMatches(item.title, words))
    .slice(0, SEARCH_NAME_LIMIT)

  if (!sermons.docs.length && !speakers.length && !series.length) return null
  return { query, sermons, speakers, series }
}
