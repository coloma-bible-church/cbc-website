import { Forbidden, type Endpoint } from 'payload'

import { canRead } from '@/access/roles'

import type { Passage } from '@/sermons/bible'
import { findPossibleDuplicates } from '@/sermons/duplicates'

const isId = (value: unknown): value is number | string =>
  (typeof value === 'number' && Number.isSafeInteger(value)) ||
  // SQLite's numbers, or MongoDB's ObjectIds
  (typeof value === 'string' && /^(\d{1,15}|[\da-f]{24})$/i.test(value))

const text = (value: unknown, max: number) =>
  typeof value === 'string' ? value.slice(0, max) : undefined

const number = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

function passages(value: unknown): Passage[] {
  if (!Array.isArray(value)) return []
  return value.slice(0, 6).flatMap((p) =>
    p && typeof p === 'object' && typeof p.book === 'string'
      ? [
          {
            book: p.book,
            startChapter: number(p.startChapter),
            startVerse: number(p.startVerse),
            endChapter: number(p.endChapter),
            endVerse: number(p.endVerse),
          },
        ]
      : [],
  )
}

/**
 * POST /api/sermons/possible-duplicates with what the sermon editor has filled in so far (its id
 * once saved, title, date, passages and recording): the other sermons it may duplicate, for the
 * note in the editor's sidebar. For accounts whose roles read sermons, drafts included.
 */
export const possibleDuplicatesEndpoint: Endpoint = {
  path: '/possible-duplicates',
  method: 'post',
  handler: async (req) => {
    if (!canRead(req.user, 'sermons')) throw new Forbidden(req.t)
    const body: Record<string, unknown> = (await req.json?.().catch(() => undefined)) ?? {}
    const duplicates = await findPossibleDuplicates(req, {
      id: isId(body.id) ? body.id : undefined,
      title: text(body.title, 200),
      date: text(body.date, 40),
      passages: passages(body.passages),
      audio: isId(body.audio) ? body.audio : undefined,
    })
    return Response.json({ duplicates })
  },
}
