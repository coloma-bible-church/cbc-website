import type { Payload } from 'payload'

import { ACTIVITY_ACTOR } from '@/activity/context'
import type { Sermon } from '@/payload-types'
import { cleanText, importContext, isThrottled } from './importMapping'
import { kebab } from './services'

/**
 * Reads a list of speakers to give sermons: tab-separated lines of a sermon's old id (its id on
 * the old site, legacyId) and the speaker's name. A header line, blank lines and lines starting
 * with # are skipped. Throws on a line it can't read, or an id listed twice with different names.
 */
export function parseSpeakerList(text: string): Map<number, string> {
  const list = new Map<number, string>()
  for (const [i, raw] of text.split(/\r?\n/).entries()) {
    const line = raw.trim()
    if (!line || line.startsWith('#') || (i === 0 && !/^\d/.test(line))) continue
    const [id, name, ...rest] = line.split('\t')
    const legacyId = Number(id)
    const speaker = cleanText(name)
    if (!Number.isInteger(legacyId) || legacyId <= 0 || !speaker || rest.some((r) => r.trim())) {
      throw new Error(`Line ${i + 1} isn't "<old id><tab><speaker>": ${line}`)
    }
    const before = list.get(legacyId)
    if (before && before !== speaker) {
      throw new Error(`Sermon ${legacyId} is listed with both ${before} and ${speaker}`)
    }
    list.set(legacyId, speaker)
  }
  return list
}

type Linked = Pick<Sermon, 'speaker' | '_status'> & { id: Sermon['id'] }

const idOf = (value: unknown) =>
  value && typeof value === 'object' && 'id' in value
    ? String(value.id)
    : value
      ? String(value)
      : ''

export type SpeakerChange =
  | { action: 'set'; draft: boolean }
  | { action: 'unchanged' }
  | { action: 'other-speaker' }
  | { action: 'editor-draft' }

/**
 * What giving a sermon a speaker does, from the sermon as the site has it (`main`) and its latest
 * version, which is what the admin shows:
 * - set: give it the speaker; draft when the sermon isn't published, so only its draft changes
 * - unchanged: it has that speaker already
 * - other-speaker: it has another one, so it's left alone unless `replace`
 * - editor-draft: it's published with a newer unpublished draft, which saving would publish
 */
export function speakerChange(
  main: Linked,
  latest: Linked | undefined,
  speakerId: unknown,
  { replace = false } = {},
): SpeakerChange {
  const current = idOf((latest ?? main).speaker)
  if (current === idOf(speakerId)) return { action: 'unchanged' }
  if (current && !replace) return { action: 'other-speaker' }
  const published = main._status === 'published'
  if (published && latest && latest._status !== 'published') return { action: 'editor-draft' }
  return { action: 'set', draft: !published }
}

export type SetSpeakersResult = {
  speakersCreated: string[]
  set: number[]
  unchanged: number[]
  otherSpeaker: { legacyId: number; has: string }[]
  editorDraft: number[]
  missing: number[]
  failed: { legacyId: number; error: string }[]
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function retrying<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    try {
      return await fn()
    } catch (err) {
      if (!isThrottled(err) || attempt >= 8) throw err
      await sleep(Math.min(30_000, 500 * 2 ** attempt))
    }
  }
}

/**
 * Gives sermons the speakers in `list`, matching sermons by old id and speakers by name (creating
 * any that don't exist yet). Published sermons are saved published, so the site shows the change
 * once its pages refresh; unpublished ones get a new draft. Writes like the import: without
 * revalidation or the duplicate checks, `delay` ms apart.
 */
export async function setSpeakers(
  payload: Payload,
  list: Map<number, string>,
  { replace = new Set<number>(), dryRun = false, delay = 250 } = {},
): Promise<SetSpeakersResult> {
  const result: SetSpeakersResult = {
    speakersCreated: [],
    set: [],
    unchanged: [],
    otherSpeaker: [],
    editorDraft: [],
    missing: [],
    failed: [],
  }
  // A new context for each write, as the import's (see importContext)
  const asScript = () =>
    ({
      overrideAccess: true,
      depth: 0,
      context: { ...importContext(), [ACTIVITY_ACTOR]: 'the speaker list script' },
    }) as const
  const key = (name: string) => cleanText(name).toLowerCase()

  const speakers = await retrying(() =>
    payload.find({
      collection: 'speakers',
      depth: 0,
      pagination: false,
      select: { name: true },
      overrideAccess: true,
    }),
  )
  const speakerIds = new Map<string, unknown>(speakers.docs.map((d) => [key(d.name), d.id]))
  const speakerNames = new Map(speakers.docs.map((d) => [String(d.id), d.name]))
  for (const name of new Set(list.values())) {
    if (speakerIds.has(key(name))) continue
    result.speakersCreated.push(name)
    if (dryRun) {
      speakerIds.set(key(name), `(new) ${name}`)
      continue
    }
    const doc = await retrying(() =>
      payload.create({ collection: 'speakers', data: { name, slug: kebab(name) }, ...asScript() }),
    )
    speakerIds.set(key(name), doc.id)
  }

  const where = { legacyId: { in: [...list.keys()] } }
  const select = { legacyId: true, speaker: true, _status: true } as const
  const [mains, latests] = [
    await retrying(() =>
      payload.find({
        collection: 'sermons',
        where,
        select,
        depth: 0,
        pagination: false,
        overrideAccess: true,
      }),
    ),
    await retrying(() =>
      payload.find({
        collection: 'sermons',
        where,
        select,
        draft: true,
        depth: 0,
        pagination: false,
        overrideAccess: true,
      }),
    ),
  ]
  const latestById = new Map(latests.docs.map((d) => [String(d.id), d]))
  const byLegacyId = new Map(mains.docs.map((d) => [d.legacyId!, d]))

  for (const [legacyId, name] of list) {
    const main = byLegacyId.get(legacyId)
    if (!main) {
      result.missing.push(legacyId)
      continue
    }
    const speaker = speakerIds.get(key(name))
    const latest = latestById.get(String(main.id))
    const change = speakerChange(main, latest, speaker, { replace: replace.has(legacyId) })
    if (change.action === 'unchanged') result.unchanged.push(legacyId)
    else if (change.action === 'editor-draft') result.editorDraft.push(legacyId)
    else if (change.action === 'other-speaker') {
      const has = idOf((latest ?? main).speaker)
      result.otherSpeaker.push({ legacyId, has: speakerNames.get(has) ?? has })
    } else if (dryRun) result.set.push(legacyId)
    else {
      try {
        await retrying(() =>
          payload.update({
            collection: 'sermons',
            id: main.id,
            data: { speaker: speaker as Sermon['speaker'] },
            draft: change.draft,
            ...asScript(),
          }),
        )
        result.set.push(legacyId)
      } catch (err) {
        result.failed.push({ legacyId, error: err instanceof Error ? err.message : String(err) })
      }
      await sleep(delay)
    }
  }
  return result
}
