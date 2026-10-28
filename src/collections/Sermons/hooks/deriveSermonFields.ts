import type { CollectionBeforeChangeHook, PayloadRequest } from 'payload'

import type { Sermon } from '@/payload-types'
import { bookIndex, formatPassage, passageChapters, type Passage } from '@/sermons/bible'

type Related = string | number | { id: string | number } | null | undefined

const idOf = (value: Related) => (value && typeof value === 'object' ? value.id : value)

async function nameOf(req: PayloadRequest, collection: 'speakers' | 'series', value: Related) {
  const id = idOf(value)
  if (id == null) return ''
  try {
    const doc = await req.payload.findByID({ collection, id, depth: 0, req })
    return 'name' in doc ? doc.name : doc.title
  } catch {
    return ''
  }
}

/** Lowercase text without accents or curly quotes, so a plain "like" query matches it */
export const normalizeSearchText = (text: string) =>
  text
    .normalize('NFKD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[‘’]/g, "'")
    .replace(/[“”]/g, '"')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim()

/** Everything the sermon search box matches against */
export async function buildSearchText(
  req: PayloadRequest,
  sermon: Pick<Partial<Sermon>, 'title' | 'description' | 'passageLabel' | 'speaker' | 'series'>,
) {
  const [speaker, series] = await Promise.all([
    nameOf(req, 'speakers', sermon.speaker),
    nameOf(req, 'series', sermon.series),
  ])
  return normalizeSearchText(
    [sermon.title, sermon.description, sermon.passageLabel, speaker, series]
      .filter(Boolean)
      .join(' | '),
  )
}

/** The passage fields that make Bible references searchable, from a sermon's passages */
export function passageFields(passages: Passage[]) {
  const valid = passages.filter((p) => bookIndex(p.book))
  return {
    bookKeys: [...new Set(valid.map((p) => bookIndex(p.book)))],
    chapterKeys: [...new Set(valid.flatMap(passageChapters))],
    passageLabel: valid.map(formatPassage).join('; '),
  }
}

/**
 * Recomputes the fields editors don't fill in. Updates only send the changed fields, so fall back
 * to the saved sermon for the rest, and always overwrite whatever the client sent for these.
 */
export const deriveSermonFields: CollectionBeforeChangeHook<Sermon> = async ({
  data,
  originalDoc,
  req,
}) => {
  const merged = { ...originalDoc, ...data }
  const derived = passageFields((merged.passages ?? []) as Passage[])
  return {
    ...data,
    ...derived,
    searchText: await buildSearchText(req, { ...merged, ...derived }),
  }
}
