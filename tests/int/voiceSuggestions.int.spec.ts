// @vitest-environment node
import { mkdtempSync, readFileSync, rmSync } from 'fs'
import os from 'os'
import path from 'path'
import { revalidateTag } from 'next/cache'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { SermonAudio } from '@/payload-types'
import { kebab } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Recordings stored by Payload itself: nothing here may reach a real Azure container
vi.hoisted(() => {
  delete process.env.AZURE_AUDIO_CONNECTION_STRING
  delete process.env.AZURE_AUDIO_ACCOUNT_BASEURL
  delete process.env.AZURE_AUDIO_CONTAINER_NAME
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
})

// Next.js isn't running: cached functions just run, and nothing is revalidated
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// The test recordings are tones of 220, 330 and 440 Hz, each standing for a speaker: the model is
// replaced by one that hears which tone a stretch is
const { embed } = vi.hoisted(() => {
  const TONES = [220, 330, 440]
  const embed = vi.fn(async (audio: Float32Array) => {
    let crossings = 0
    // Past the first half second, which may be silent where decoding started
    for (let i = 8001; i < audio.length; i++) if (audio[i - 1] < 0 !== audio[i] < 0) crossings++
    const frequency = crossings / 2 / ((audio.length - 8000) / 16000)
    const nearest = TONES.reduce(
      (best, tone, i) =>
        Math.abs(tone - frequency) < Math.abs(TONES[best] - frequency) ? i : best,
      0,
    )
    return Float32Array.from({ length: 192 }, (_, i) => (i === nearest ? 1 : 0))
  })
  return { embed }
})
vi.mock('@/sermons/voice/model', async (original) => ({
  ...(await original<typeof import('@/sermons/voice/model')>()),
  embed,
}))

let payload: Payload
let stop: () => Promise<void>
let token: string
let staticDir: string | undefined
let tempDir: string
const context = { disableRevalidate: true }

beforeAll(async () => {
  ;({ payload, stop } = await startTestPayload('voiceSuggestions'))
  const credentials = { email: 'editor@example.test', password: 'voice-test-password' }
  await payload.create({
    collection: 'users',
    data: { ...credentials, name: 'Ed Editor', roles: ['sermons'] },
  })
  token = (await payload.login({ collection: 'users', data: credentials })).token!
  // Files go to a folder of the test's own; reading them back goes through Payload's file route
  const upload = payload.collections['sermon-audio'].config.upload
  staticDir = upload.staticDir
  tempDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-voice-'))
  upload.staticDir = tempDir
  vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) =>
    handleEndpoints({ config: payload.config, request: new Request(input, init) }),
  )
})

afterAll(async () => {
  vi.restoreAllMocks()
  if (staticDir) payload.collections['sermon-audio'].config.upload.staticDir = staticDir
  await stop?.()
  rmSync(tempDir, { recursive: true, force: true })
})

const api = (path: string, init: RequestInit = {}, as: string | undefined = token) =>
  handleEndpoints({
    config: payload.config,
    request: new Request(`http://localhost/api${path}`, {
      ...init,
      headers: {
        'Content-Type': 'application/json',
        ...(as ? { Authorization: `JWT ${as}` } : {}),
      },
    }),
  })

const upload = (tone: number, name: string) => {
  const data = readFileSync(new URL(`../fixtures/voice/tone-${tone}.mp3`, import.meta.url))
  return payload.create({
    collection: 'sermon-audio',
    data: {},
    file: { data, mimetype: 'audio/mpeg', name, size: data.length },
    context,
  })
}
const speaker = async (name: string) =>
  (await payload.create({ collection: 'speakers', data: { name, slug: kebab(name) }, context })).id
let day = 0
const sermon = (audio: SermonAudio['id'], speakerId: number | null, published = true) =>
  payload.create({
    collection: 'sermons',
    data: {
      title: `Sermon ${++day}`,
      slug: '',
      date: new Date(Date.UTC(2019, 0, day * 7, 16)).toISOString(),
      audio,
      speaker: speakerId,
      _status: published ? 'published' : 'draft',
    },
    draft: !published,
    context,
  })
type Answer = {
  status: string
  reason?: string
  suggestions?: { speaker: string; name: string; score: number; strength: string }[]
  closeCall?: boolean
  scores?: Record<string, { score: number; strength: string | null }>
}
const ask = async (audio: unknown, as?: string) => {
  const res = await api(
    '/sermons/voice-matches',
    { method: 'POST', body: JSON.stringify({ audio }) },
    as,
  )
  return {
    status: res.status,
    answer: res.status === 200 ? ((await res.json()) as Answer) : undefined,
  }
}

describe('speaker suggestions', () => {
  let pruitt: number
  let brown: number

  beforeAll(async () => {
    pruitt = await speaker('Robert Pruitt')
    brown = await speaker('William Brown')
    const known = [await upload(220, 'pruitt-1.mp3'), await upload(330, 'brown-1.mp3')]
    await sermon(known[0].id, pruitt)
    await sermon(known[1].id, brown)
    // An unpublished sermon's speaker isn't taken as known
    const draftOnly = await upload(440, 'draft-only.mp3')
    await sermon(draftOnly.id, brown, false)
    // Known voices are recordings already listened to, as the backfill does for all of them
    for (const recording of [...known, draftOnly]) await ask(recording.id)
  })

  it('say who a new recording sounds like, listening to it once', async () => {
    const recording = await upload(220, 'new-220.mp3')
    embed.mockClear()
    const { status, answer } = await ask(recording.id)
    expect(status).toBe(200)
    expect(answer).toMatchObject({
      status: 'heard',
      suggestions: [
        { speaker: String(pruitt), name: 'Robert Pruitt', score: 1, strength: 'strong' },
      ],
      closeCall: false,
    })
    expect(answer!.scores![String(brown)]).toEqual({ score: 0, strength: null })
    // Each tenth of the 24-second recording that fits a 10-second stretch: the first five
    expect(embed).toHaveBeenCalledTimes(5)
    const { docs } = await payload.find({
      collection: 'voiceprints',
      where: { recording: { equals: recording.id } },
      overrideAccess: true,
    })
    expect(docs).toHaveLength(1)
    // Asked again, it's known
    embed.mockClear()
    expect((await ask(recording.id)).answer).toMatchObject({ status: 'heard' })
    expect(embed).not.toHaveBeenCalled()
  })

  it('suggest nobody for a voice they don’t know', async () => {
    const recording = await upload(440, 'stranger.mp3')
    expect((await ask(recording.id)).answer).toMatchObject({ status: 'heard', suggestions: [] })
  })

  it('say why when a recording can’t be listened to', async () => {
    const now = new Date().toISOString()
    const m4a = await payload.db.create({
      collection: 'sermon-audio',
      data: {
        filename: 'phone.m4a',
        mimeType: 'audio/mp4',
        filesize: 1000,
        createdAt: now,
        updatedAt: now,
      },
    })
    expect((await ask(m4a.id)).answer).toEqual({
      status: 'unheard',
      reason: 'Only MP3 recordings can be listened to',
    })
    expect((await ask(null)).answer).toEqual({ status: 'none' })
    expect((await ask(999999)).answer).toEqual({ status: 'none' })
  })

  it('are only for accounts whose roles read sermons, and voiceprints are never readable', async () => {
    const recording = await upload(220, 'anon.mp3')
    expect((await ask(recording.id, '')).status).toBe(403)
    expect((await api('/voiceprints')).status).toBe(403)
    expect((await api('/voiceprints', {}, '')).status).toBe(403)
  })

  it('flag a published sermon whose recording sounds like someone else on the dashboard', async () => {
    const recording = await upload(220, 'given-to-brown.mp3')
    const wrong = await sermon(recording.id, brown)
    await ask(recording.id)
    const res = await api('/sermons/voice-check')
    expect(res.status).toBe(200)
    const { mismatches } = (await res.json()) as {
      mismatches: { id: string; speaker: string; soundsLike: string }[]
    }
    expect(mismatches).toEqual([
      expect.objectContaining({
        id: String(wrong.id),
        speaker: 'William Brown',
        soundsLike: 'Robert Pruitt',
      }),
    ])
    expect((await api('/sermons/voice-check', {}, '')).status).toBe(403)
  })

  it('let an editor say the speaker is right, until the speaker or the file changes', async () => {
    // A speaker whose one other known recording is another voice, given a recording of Pruitt's
    const black = await speaker('Mark Black')
    const own = await upload(330, 'black-1.mp3')
    await sermon(own.id, black)
    await ask(own.id)
    const recording = await upload(220, 'sure-it-is-black.mp3')
    const doc = await sermon(recording.id, black)
    await ask(recording.id)
    const flagged = async () => {
      const res = await api('/sermons/voice-check')
      const { mismatches } = (await res.json()) as {
        mismatches: { id: string; recording: string; speakerId: string }[]
      }
      return mismatches.some((m) => m.id === String(doc.id))
    }
    const say = (speaker: unknown, as?: string) =>
      api(
        '/sermons/voice-confirm',
        { method: 'POST', body: JSON.stringify({ audio: recording.id, speaker }) },
        as,
      )
    const confirmation = async () =>
      (await payload.findByID({ collection: 'sermon-audio', id: recording.id, depth: 0 }))
        .speakerConfirmed?.speaker ?? null

    expect(await flagged()).toBe(true)
    const res = await say(String(black))
    expect(res.status).toBe(200)
    expect(await res.json()).toMatchObject({
      confirmed: { speaker: String(black), by: 'Ed Editor' },
    })
    expect(await flagged()).toBe(false)
    // The note says so, and who did
    expect((await ask(recording.id)).answer).toMatchObject({
      confirmed: { speaker: String(black), by: 'Ed Editor' },
    })

    // Taken back
    expect((await (await say(null)).json()).confirmed).toBeNull()
    expect(await flagged()).toBe(true)

    // Choosing another speaker takes it back, so choosing the first again is flagged again
    await say(black)
    await payload.update({ collection: 'sermons', id: doc.id, data: { speaker: pruitt }, context })
    expect(await confirmation()).toBeNull()
    await payload.update({ collection: 'sermons', id: doc.id, data: { speaker: black }, context })
    expect(await flagged()).toBe(true)

    // Said before the sermon is saved with that speaker, as the note offers it, it stays
    await payload.update({ collection: 'sermons', id: doc.id, data: { speaker: pruitt }, context })
    await say(black)
    await payload.update({ collection: 'sermons', id: doc.id, data: { speaker: black }, context })
    expect(await confirmation()).toBe(black)
    expect(await flagged()).toBe(false)
    // And for a new sermon
    const another = await upload(220, 'also-black.mp3')
    await ask(another.id)
    await api('/sermons/voice-confirm', {
      method: 'POST',
      body: JSON.stringify({ audio: another.id, speaker: black }),
    })
    await sermon(another.id, black)
    expect(
      (await payload.findByID({ collection: 'sermon-audio', id: another.id, depth: 0 }))
        .speakerConfirmed?.speaker,
    ).toBe(black)

    // Only the endpoint writes it: the recording's own form or REST can't
    const patch = await api(`/sermon-audio/${recording.id}`, {
      method: 'PATCH',
      body: JSON.stringify({ speakerConfirmed: { speaker: pruitt } }),
    })
    expect(patch.status).toBe(200)
    expect(await confirmation()).toBe(black)

    // So does a new file, which is a new voice
    await say(black)
    expect(await confirmation()).toBe(black)
    const data = readFileSync(new URL('../fixtures/voice/tone-330.mp3', import.meta.url))
    await payload.update({
      collection: 'sermon-audio',
      id: recording.id,
      data: {},
      file: { data, mimetype: 'audio/mpeg', name: 'replaced.mp3', size: data.length },
      context,
    })
    expect(await confirmation()).toBeNull()

    // Only for accounts whose roles edit recordings, and only about a real recording and speaker
    expect((await say(black, '')).status).toBe(403)
    expect((await say('not an id')).status).toBe(400)
    expect((await say(999999)).status).toBe(404)
    // Three recordings to listen to and a few dozen requests, while other test files run beside it
  }, 60_000)

  it('take a speaker just corrected into account at once', async () => {
    const recording = await upload(330, 'corrected.mp3')
    const doc = await sermon(recording.id, pruitt)
    vi.mocked(revalidateTag).mockClear()
    // As an editor saves it: revalidation on
    await payload.update({ collection: 'sermons', id: doc.id, data: { speaker: brown } })
    // Expired, not refreshed in the background: the next check sees the change
    expect(revalidateTag).toHaveBeenCalledWith('voices', { expire: 0 })
  })

  it('forget a recording’s voiceprints when it’s deleted', async () => {
    const recording = await upload(330, 'to-delete.mp3')
    await ask(recording.id)
    const count = async () =>
      (
        await payload.count({
          collection: 'voiceprints',
          where: { recording: { equals: recording.id } },
          overrideAccess: true,
        })
      ).totalDocs
    expect(await count()).toBe(1)
    await payload.delete({ collection: 'sermon-audio', id: recording.id, context })
    expect(await count()).toBe(0)
  })
})
