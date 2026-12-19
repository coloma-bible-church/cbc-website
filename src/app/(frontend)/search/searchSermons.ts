import type { Payload } from 'payload'

import { normalizeSearchText } from '@/collections/Sermons/hooks/deriveSermonFields'
import {
  findSermons,
  getSermonFacets,
  parseSermonQuery,
  searchesForNothing,
  type SermonFacets,
  type SermonQuery,
  type SermonResults,
} from '@/sermons/queries'

// The site search shows the best few of each; the sermon list has the rest, newest first. The
// sermons fill two columns on a desktop (SermonList), so an even number of them.
export const SEARCH_SERMON_LIMIT = 6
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
 * Whether a title has each of a search's words (SermonQuery's text) somewhere in it, as the sermon
 * search finds words: "grace" is in "A Foundation in Grace", and "god's" in "God’s Love"
 */
export function titleMatches(title: string, text: string): boolean {
  const normalized = normalizeSearchText(title)
  return text.split(' ').every((word) => normalized.includes(word))
}

/**
 * The first few sermons a search finds, with those that have the words in their titles first:
 * "grace" lists "A Foundation in Grace" before newer sermons that only belong to a series with
 * Grace in its name. Each part stays newest first, and the count is still of every match.
 */
async function titlesFirst(
  payload: Payload,
  query: SermonQuery,
  newest: SermonResults,
): Promise<SermonResults> {
  const { text } = query
  // A search for a passage keeps the sermon list's order
  if (!text || query.reference) return newest

  // When every match is shown, they're all here to put in order. Otherwise, ask for the newest
  // whose titles have the words. Unlike the search text, titles keep their curly quotes and
  // accents, so there an apostrophe stands for any one character ("god_s" is like "God’s"), and a
  // title with an accent the search lacks is only listed among the rest.
  const inTitles =
    newest.totalDocs <= newest.docs.length
      ? newest.docs.filter((sermon) => titleMatches(sermon.title, text))
      : (
          await findSermons(payload, query, {}, SEARCH_SERMON_LIMIT, {
            title: { like: text.replace(/'/g, '_') },
          })
        ).docs
  if (!inTitles.length) return newest

  // The newest of the rest are among the newest of all
  const first = new Set(inTitles.map((sermon) => String(sermon.id)))
  const rest = newest.docs.filter((sermon) => !first.has(String(sermon.id)))
  return { ...newest, docs: [...inTitles, ...rest].slice(0, SEARCH_SERMON_LIMIT) }
}

/**
 * The published sermons, speakers and series that a site search finds, or null for none. Sermons
 * are found as the sermon list's search finds them, by words or a Bible passage, with those that
 * have the words in their titles first (titlesFirst). Speakers and series are matched by name from
 * the cached filter choices, which are few, rather than by a query of their own. Searches are
 * endless, so none of this is cached.
 */
export async function searchSermons(payload: Payload, q: string): Promise<SermonSearch | null> {
  const query = parseSermonQuery({ q })
  // Nothing typed, or no words or passage in it (punctuation, say): it matches nothing, as on the
  // sermon list
  if (!query.q || searchesForNothing(query)) return null

  // A passage such as "John 3:16" has no words to look for in names
  const words = query.text ? wordsOf(query.text) : []
  const [sermons, facets] = await Promise.all([
    findSermons(payload, query, {}, SEARCH_SERMON_LIMIT).then((newest) =>
      titlesFirst(payload, query, newest),
    ),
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
