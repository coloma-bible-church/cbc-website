// @vitest-environment node
import { createHash } from 'crypto'
import { mkdtempSync, rmSync } from 'fs'
import { createRequire } from 'module'
import os from 'os'
import path from 'path'
import { handleEndpoints, type Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi, type MockInstance } from 'vitest'

import type { Sermon } from '@/payload-types'
import { givePublicIdsToOldRecordings } from '@/sermons/audioPublicId'
import { importContext } from '@/sermons/importMapping'
import {
  audioRedirectURL,
  buildPodcastFeed,
  episodeGuid,
  feedLastModified,
  findPodcastEpisodes,
  isNotModified,
  toPodcastEpisode,
  type PodcastEpisode,
} from '@/sermons/podcast'
import { PODCAST } from '@/sermons/podcastConfig'
import { findLatestSermon, findSermons } from '@/sermons/queries'
import { sermonAudioPath, storedFileURL } from '@/sermons/urls'
import { getServerSideURL } from '@/utilities/getURL'
import { startTestPayload } from '../helpers/testPayload'

// Recordings stored by Payload itself, whatever .env says: the upload tests mustn't reach a real
// Azure container. The storage plugins read their settings when the config loads.
vi.hoisted(() => {
  delete process.env.AZURE_AUDIO_CONNECTION_STRING
  delete process.env.AZURE_AUDIO_ACCOUNT_BASEURL
  delete process.env.AZURE_AUDIO_CONTAINER_NAME
  delete process.env.AZURE_STORAGE_CONNECTION_STRING
})

// The feed route caches through Next.js, which isn't running here; record how it asks to cache.
// In a list of our own, not a mock's call history: the routes ask when an earlier test first
// imports them, and Vitest clears mocks' histories before each test.
const { cacheCalls } = vi.hoisted(() => ({
  cacheCalls: [] as { keys?: string[]; opts?: unknown }[],
}))
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown, keys?: string[], opts?: unknown) => {
    // Without the build's id, which src/utilities/cache.ts puts first
    cacheCalls.push({ keys: keys?.slice(1), opts })
    return fn
  },
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// jsdom ships without types; only its XML parser is needed
const { JSDOM } = createRequire(import.meta.url)('jsdom') as {
  JSDOM: new () => { window: { DOMParser: typeof DOMParser } }
}
const { DOMParser: XMLParser } = new JSDOM().window

const BASE = 'https://colomabible.org'
// A recording's public id: a random UUID
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/

/** Parses the feed strictly, failing on anything that isn't well-formed, namespaced XML */
function parse(feed: string): Document {
  const doc = new XMLParser().parseFromString(feed, 'application/xml')
  const error = doc.getElementsByTagName('parsererror')[0]
  if (error) throw new Error(`Invalid XML: ${error.textContent}`)
  return doc
}

const text = (parent: Document | Element, tag: string) =>
  parent.getElementsByTagName(tag)[0]?.textContent ?? undefined

const items = (doc: Document) => [...doc.getElementsByTagName('item')]

const episode = (id: number, overrides: Partial<PodcastEpisode> = {}): PodcastEpisode => ({
  id,
  title: `Sermon ${id}`,
  slug: `2024-03-${String(id).padStart(2, '0')}-sermon-${id}`,
  date: new Date(Date.UTC(2024, 2, id, 15)).toISOString(),
  updatedAt: new Date(Date.UTC(2024, 3, id)).toISOString(),
  service: 'morning',
  audio: {
    id: 100 + id,
    path: `/sermons/audio/0d9a4c6e-5b1f-4e2a-9c3d-${String(id).padStart(12, '0')}.mp3`,
    filename: `sermon-${id}.mp3`,
    filesize: 40_000_000 + id,
    mimeType: 'audio/mpeg',
    duration: 2700.4,
  },
  ...overrides,
})

const feedOf = (episodes: PodcastEpisode[]) =>
  parse(buildPodcastFeed({ episodes, config: PODCAST, baseURL: BASE }))

describe('podcast feed', () => {
  it('describes the show with the tags Apple and Spotify require', () => {
    const doc = feedOf([episode(1)])
    const rss = doc.documentElement
    expect(rss.tagName).toBe('rss')
    expect(rss.getAttribute('version')).toBe('2.0')
    for (const ns of ['itunes', 'podcast', 'atom', 'content']) {
      expect(rss.getAttribute(`xmlns:${ns}`), ns).toBeTruthy()
    }

    const channel = doc.getElementsByTagName('channel')[0]
    const own = (tag: string) => [...channel.children].filter((el) => el.tagName === tag)
    expect(own('title')[0].textContent).toBe('Coloma Bible Church Sermons')
    expect(own('link')[0].textContent).toBe(`${BASE}/sermons`)
    expect(own('description')[0].textContent).toBe(PODCAST.description)
    expect(text(channel, 'language')).toBe('en-us')
    expect(text(channel, 'copyright')).toBe('Coloma Bible Church')
    expect(own('itunes:author')[0].textContent).toBe('Coloma Bible Church')
    expect(text(channel, 'itunes:name')).toBe('Coloma Bible Church')
    expect(text(channel, 'itunes:email')).toBe('webmaster@colomabible.org')
    expect(own('itunes:explicit')[0].textContent).toBe('false')
    expect(text(channel, 'itunes:type')).toBe('episodic')
    expect(text(channel, 'podcast:guid')).toBe('d2e34de4-d319-5430-969f-b6c16c33810e')

    const category = own('itunes:category')
    expect(category).toHaveLength(1)
    expect(category[0].getAttribute('text')).toBe('Religion & Spirituality')
    expect(category[0].children[0].getAttribute('text')).toBe('Christianity')

    const self = doc.getElementsByTagName('atom:link')[0]
    expect(self.getAttribute('href')).toBe(`${BASE}/podcast.xml`)
    expect(self.getAttribute('rel')).toBe('self')
    expect(self.getAttribute('type')).toBe('application/rss+xml')

    const locked = doc.getElementsByTagName('podcast:locked')[0]
    expect(locked.textContent).toBe('yes')
    expect(locked.getAttribute('owner')).toBe('webmaster@colomabible.org')

    // No artwork yet, so no image tags
    expect(doc.getElementsByTagName('itunes:image')).toHaveLength(0)
    expect(own('image')).toHaveLength(0)
  })

  it('names the address actually served and includes artwork once it is set', () => {
    const feed = buildPodcastFeed({
      episodes: [],
      config: { ...PODCAST, image: '/podcast/artwork.jpg' },
      baseURL: 'https://staging.example.test/',
      selfURL: 'https://staging.example.test/podcast.xml',
    })
    const doc = parse(feed)
    expect(doc.getElementsByTagName('atom:link')[0].getAttribute('href')).toBe(
      'https://staging.example.test/podcast.xml',
    )
    expect(doc.getElementsByTagName('itunes:image')[0].getAttribute('href')).toBe(
      'https://staging.example.test/podcast/artwork.jpg',
    )
    const image = doc.getElementsByTagName('image')[0]
    expect(text(image, 'url')).toBe('https://staging.example.test/podcast/artwork.jpg')
    expect(text(image, 'title')).toBe(PODCAST.title)
    expect(text(image, 'link')).toBe('https://staging.example.test/sermons')
    expect(items(doc)).toHaveLength(0)
  })

  it('lists each recording as an episode, newest first', () => {
    const doc = feedOf([
      episode(1),
      episode(3, {
        legacyId: 4512,
        speaker: 'William Brown',
        audio: {
          id: 7,
          // A recording saved before there were public ids, which has its id from MongoDB
          path: '/sermons/audio/6720f1a2b3c4d5e6f7a8b9c0.m4a',
          filename: 'Old Sermon.M4A',
          filesize: 1234,
          mimeType: 'audio/mp4',
          duration: null,
        },
      }),
      episode(2),
    ])
    const [third, , first] = items(doc)
    expect(items(doc).map((item) => text(item, 'title'))).toEqual([
      'Sermon 3',
      'Sermon 2',
      'Sermon 1',
    ])

    expect(text(first, 'link')).toBe(`${BASE}/sermons/2024-03-01-sermon-1`)
    const guid = first.getElementsByTagName('guid')[0]
    expect(guid.textContent).toBe('cbc-sermon-1')
    expect(guid.getAttribute('isPermaLink')).toBe('false')
    expect(text(first, 'pubDate')).toBe('Fri, 01 Mar 2024 15:00:00 +0000')
    const enclosure = first.getElementsByTagName('enclosure')[0]
    // By the recording's public id, never its id
    expect(enclosure.getAttribute('url')).toBe(
      `${BASE}/sermons/audio/0d9a4c6e-5b1f-4e2a-9c3d-000000000001.mp3`,
    )
    expect(enclosure.getAttribute('length')).toBe('40000001')
    expect(enclosure.getAttribute('type')).toBe('audio/mpeg')
    expect(text(first, 'itunes:duration')).toBe('2700')
    expect(text(first, 'itunes:explicit')).toBe('false')
    expect(text(first, 'itunes:episodeType')).toBe('full')
    expect(first.getElementsByTagName('podcast:person')).toHaveLength(0)

    // Imported: keeps the old site's id; an M4A recording of unknown duration
    expect(text(third, 'guid')).toBe('cbc-sermon-4512')
    const m4a = third.getElementsByTagName('enclosure')[0]
    expect(m4a.getAttribute('url')).toBe(`${BASE}/sermons/audio/6720f1a2b3c4d5e6f7a8b9c0.m4a`)
    expect(m4a.getAttribute('type')).toBe('audio/x-m4a')
    expect(third.getElementsByTagName('itunes:duration')).toHaveLength(0)
    expect(text(third, 'podcast:person')).toBe('William Brown')
  })

  it('keeps an episode’s guid when its title, slug or date change', () => {
    const before = episode(5, { legacyId: 99 })
    const after = { ...before, title: 'Renamed', slug: 'renamed', date: '2025-01-01T00:00:00Z' }
    expect(episodeGuid(after)).toBe(episodeGuid(before))
    expect(text(items(feedOf([after]))[0], 'guid')).toBe('cbc-sermon-99')
    expect(episodeGuid(episode(5))).toBe('cbc-sermon-5')
  })

  it('keeps the guid a sermon has stored, whatever its id becomes', () => {
    // As the move from MongoDB stores it: the guid the sermon's old id gave it
    const moved = episode(5, { podcastGuid: 'cbc-sermon-6720f1a2b3c4d5e6f7a8b9c0' })
    expect(episodeGuid(moved)).toBe('cbc-sermon-6720f1a2b3c4d5e6f7a8b9c0')
    expect(text(items(feedOf([moved]))[0], 'guid')).toBe('cbc-sermon-6720f1a2b3c4d5e6f7a8b9c0')
    expect(episodeGuid(episode(6, { podcastGuid: '' }))).toBe('cbc-sermon-6')
  })

  it('writes a description when the sermon has none', () => {
    const doc = feedOf([
      episode(1, {
        passageLabel: 'John 3:1–21',
        speaker: 'William Brown',
        series: 'John',
      }),
      episode(2, { service: 'sunday-school', passageLabel: 'Ruth 1', speaker: 'Tom Smith' }),
      episode(3),
      episode(4, { description: '  Our own words.  ' }),
      episode(5, { series: 'Who Is Jesus?' }),
    ])
    const descriptions = Object.fromEntries(
      items(doc).map((item) => [text(item, 'title'), text(item, 'description')]),
    )
    expect(descriptions).toEqual({
      'Sermon 1': 'A sermon on John 3:1–21 by William Brown, part of the series John.',
      'Sermon 2': 'A Sunday School lesson on Ruth 1 by Tom Smith.',
      'Sermon 3': 'A sermon from Coloma Bible Church.',
      'Sermon 4': 'Our own words.',
      'Sermon 5': 'A sermon, part of the series Who Is Jesus?',
    })
  })

  it('gives titles and names curly apostrophes and quotes, as the site shows them', () => {
    const [item] = items(
      feedOf([
        episode(1, {
          title: `'Tis "Finished"`,
          speaker: "Dan O'Brien",
          series: "God's Promises",
          passageLabel: 'John 19',
        }),
      ]),
    )
    expect(text(item, 'title')).toBe('’Tis “Finished”')
    expect(text(item, 'podcast:person')).toBe('Dan O’Brien')
    expect(text(item, 'description')).toBe(
      'A sermon on John 19 by Dan O’Brien, part of the series God’s Promises.',
    )
    // A description of the sermon's own is shown the same way
    const [own] = items(feedOf([episode(1, { description: `It's "finished."` })]))
    expect(text(own, 'description')).toBe('It’s “finished.”')
  })

  it('escapes text, drops characters XML forbids and keeps descriptions as safe HTML', () => {
    const title = 'Faith & "Works" <Part 1>\u0001 it’s James\u000B 2' + String.fromCharCode(0xfffe)
    const description = 'Grace & peace.\r\n<script>alert(1)</script> ]]> done\n\nSecond paragraph'
    const feed = buildPodcastFeed({
      episodes: [episode(1, { title, description, speaker: 'Smith & Sons' })],
      config: PODCAST,
      baseURL: BASE,
    })
    for (const c of [1, 0xb, 0xfffe]) expect(feed).not.toContain(String.fromCharCode(c))
    expect(feed).not.toContain('<script>')

    const [item] = items(parse(feed))
    expect(text(item, 'title')).toBe('Faith & “Works” <Part 1> it’s James 2')
    expect(text(item, 'podcast:person')).toBe('Smith & Sons')
    // After XML parsing, the description is HTML in which the text's own markup is escaped
    expect(text(item, 'description')).toBe(
      '<p>Grace &amp; peace.<br>&lt;script&gt;alert(1)&lt;/script&gt; ]]&gt; done</p><p>Second paragraph</p>',
    )
  })

  it('gives a recording shared by several sermons to the one preached on its date', () => {
    // A real case: the old site's sermon of 2023-08-06 reused the recording of 2020-08-23
    const recording = { ...episode(1).audio, filename: '8-23-20-p-m.mp3' }
    const doc = feedOf([
      episode(1, { date: '2023-08-06T15:00:00.000Z', audio: recording }),
      episode(2, { date: '2020-08-23T22:00:00.000Z', audio: recording }),
      episode(3, { service: 'sunday-school' }),
    ])
    expect(items(doc).map((item) => text(item, 'guid'))).toEqual(['cbc-sermon-3', 'cbc-sermon-2'])
    expect(doc.getElementsByTagName('enclosure')[1].getAttribute('url')).toBe(
      `${BASE}/sermons/audio/0d9a4c6e-5b1f-4e2a-9c3d-000000000001.mp3`,
    )

    // By the date in Michigan: 8:30 pm on the 23rd there is already the 24th in UTC
    const late = feedOf([
      episode(1, { date: '2020-08-16T15:00:00.000Z', audio: recording }),
      episode(2, { date: '2020-08-24T00:30:00.000Z', audio: recording }),
      episode(3, { date: '2020-08-30T15:00:00.000Z', audio: recording }),
    ])
    expect(items(late).map((item) => text(item, 'guid'))).toEqual(['cbc-sermon-2'])
  })

  it('otherwise gives a shared recording to the oldest sermon, which had it first', () => {
    // No date in the file name
    const undated = episode(1).audio
    // A date that none of its sermons has
    const unmatched = { ...episode(3).audio, filename: '1-11-2017-a-m.mp3' }
    // A date that two of its sermons have
    const twice = { ...episode(5).audio, filename: '2024-3-6-a-m.mp3' }
    const doc = feedOf([
      episode(2, { audio: undated }),
      episode(1),
      episode(4, { audio: unmatched }),
      episode(3, { audio: unmatched }),
      episode(6, { audio: twice }),
      episode(16, { date: '2024-03-06T19:00:00.000Z', audio: twice }),
      episode(5, { audio: twice }),
    ])
    expect(items(doc).map((item) => text(item, 'guid'))).toEqual([
      'cbc-sermon-5',
      'cbc-sermon-3',
      'cbc-sermon-1',
    ])
  })

  it('gives the enclosure the file in use, and keeps the episode as it was', () => {
    const { speaker: _speaker, series: _series, audio, ...sermon } = episode(1)
    const { path: _path, ...file } = audio
    const recording = {
      ...file,
      publicId: '0d9a4c6e-5b1f-4e2a-9c3d-000000000001',
      filename: '8-23-20-p-m.m4a',
      mimeType: 'audio/mp4',
      url: '/x.m4a',
      cleaned: { file: 'cleaned/x.mp3', filesize: 555, duration: 2600 },
      updatedAt: '',
      createdAt: '',
    }
    const cleaned = toPodcastEpisode({ ...sermon, audio: recording })!
    const original = toPodcastEpisode({
      ...sermon,
      audio: { ...recording, sound: { useOriginal: true } },
    })!
    const enclosure = (from: PodcastEpisode) => {
      const [item] = items(feedOf([from]))
      const tag = item.getElementsByTagName('enclosure')[0]
      return [
        ...['url', 'length', 'type'].map((name) => tag.getAttribute(name)),
        text(item, 'itunes:duration'),
      ]
    }
    const address = `${BASE}/sermons/audio/${recording.publicId}`
    expect(enclosure(cleaned)).toEqual([`${address}.mp3`, '555', 'audio/mpeg', '2600'])
    expect(enclosure(original)).toEqual([`${address}.m4a`, '40000001', 'audio/x-m4a', '2700'])
    // The original's name, for the date in it, and the same guid either way
    expect(cleaned.audio.filename).toBe('8-23-20-p-m.m4a')
    expect(episodeGuid(cleaned)).toBe(episodeGuid(original))
  })

  it('leaves out sermons without a recording', () => {
    const { speaker: _speaker, series: _series, audio, ...sermon } = episode(1)
    expect(toPodcastEpisode({ ...sermon, audio: null })).toBeUndefined()
    // Only an id: the recording was deleted
    expect(toPodcastEpisode({ ...sermon, audio: 5 })).toBeUndefined()
    // No public id yet, so no address: saved before there were public ids, and the site hasn't
    // started since
    const { path: _path, ...file } = audio
    const unaddressed = { ...file, publicId: null, updatedAt: '', createdAt: '' }
    expect(toPodcastEpisode({ ...sermon, audio: unaddressed })).toBeUndefined()
    const publicId = '0d9a4c6e-5b1f-4e2a-9c3d-000000000001'
    expect(
      toPodcastEpisode({
        ...sermon,
        speaker: { id: 1, name: 'William Brown', slug: 'wb', updatedAt: '', createdAt: '' },
        series: 3,
        audio: { ...file, publicId, updatedAt: '', createdAt: '', url: '/x.mp3' },
      }),
    ).toEqual({ ...sermon, speaker: 'William Brown', audio })
  })

  it('reports when the newest sermon changed', () => {
    expect(feedLastModified([])).toBeUndefined()
    expect(feedLastModified([episode(2), episode(9), episode(4)])?.toISOString()).toBe(
      '2024-04-09T00:00:00.000Z',
    )
  })

  it('keeps a page of episodes small enough for the Next.js data cache', () => {
    // Next.js stores the result as JSON inside JSON and skips anything over 2 MB
    const page = Array.from({ length: 250 }, (_, i) =>
      episode(i + 1, {
        title: 'A'.repeat(200),
        description: 'Words of the sermon, "quoted". '.repeat(65).slice(0, 2000),
        passageLabel: '1 Corinthians 15:1–58; Romans 5:12–21',
        speaker: 'William Brown',
        series: 'The Resurrection',
      }),
    )
    const size = JSON.stringify({ body: JSON.stringify({ episodes: page, totalPages: 4 }) }).length
    expect(size).toBeLessThan(2 * 1024 * 1024)
  })
})

describe('podcast:guid', () => {
  // RFC 9562 name-based UUID (version 5, SHA-1)
  function uuidv5(name: string, namespace: string): string {
    const hash = createHash('sha1')
      .update(Buffer.from(namespace.replace(/-/g, ''), 'hex'))
      .update(name, 'utf8')
      .digest()
    hash[6] = (hash[6] & 0x0f) | 0x50
    hash[8] = (hash[8] & 0x3f) | 0x80
    const hex = hash.subarray(0, 16).toString('hex')
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
  }

  it('is the UUIDv5 of the feed URL in the Podcasting 2.0 namespace', () => {
    // Python's documented example, to check the helper itself
    expect(uuidv5('python.org', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe(
      '886313e1-3b8a-5372-9b90-0c9aee199e5d',
    )
    const name = PODCAST.feedUrl.replace(/^[a-z]+:\/\//, '').replace(/\/+$/, '')
    expect(name).toBe('colomabible.org/podcast.xml')
    expect(uuidv5(name, 'ead4c236-bf58-58c6-a2c6-a6b28d128cb6')).toBe(PODCAST.guid)
  })
})

describe('audio redirects', () => {
  const storage = 'https://staudabc123.blob.core.windows.net/sermons'

  it('allows the audio container over https and paths on this site', () => {
    expect(
      audioRedirectURL('https://staudabc123.blob.core.windows.net/sermons/a b.mp3', storage),
    ).toBe('https://staudabc123.blob.core.windows.net/sermons/a%20b.mp3')
    expect(audioRedirectURL('/api/sermon-audio/file/a b.mp3', storage)).toBe(
      '/api/sermon-audio/file/a%20b.mp3',
    )
    expect(audioRedirectURL('/api/sermon-audio/file/a.mp3', undefined)).toBe(
      '/api/sermon-audio/file/a.mp3',
    )
  })

  it('refuses anywhere else', () => {
    for (const url of [
      undefined,
      null,
      '',
      'http://staudabc123.blob.core.windows.net/sermons/a.mp3',
      'https://staudabc123.blob.core.windows.net/import/a.mp3',
      'https://staudabc123.blob.core.windows.net/sermons-old/a.mp3',
      'https://staudabc123.blob.core.windows.net.example.com/sermons/a.mp3',
      'https://other.blob.core.windows.net/sermons/a.mp3',
      'https://user:pass@staudabc123.blob.core.windows.net/sermons/a.mp3',
      'https://example.com/sermons/a.mp3',
      '//example.com/a.mp3',
      '/\\example.com/a.mp3',
      '/\t/example.com/a.mp3',
      'javascript:alert(1)',
      'sermons/a.mp3',
      'not a url',
    ]) {
      expect(audioRedirectURL(url, storage), String(url)).toBeUndefined()
    }
    // Without the storage account configured, only local paths
    expect(
      audioRedirectURL('https://staudabc123.blob.core.windows.net/sermons/a.mp3', undefined),
    ).toBeUndefined()
  })

  it('encodes a file name once, however the file is stored', () => {
    const names = {
      'Sermon #3.mp3': 'Sermon%20%233.mp3',
      '100% Grace.mp3': '100%25%20Grace.mp3',
      'a b.mp3': 'a%20b.mp3',
    }
    for (const [name, encoded] of Object.entries(names)) {
      // The Azure plugin puts the bare name after the container and the upload's own folder
      const azure = `${storage}/6f1c2a/${name}`
      expect(storedFileURL(azure)).toBe(`${storage}/6f1c2a/${encoded}`)
      expect(audioRedirectURL(azure, storage)).toBe(`${storage}/6f1c2a/${encoded}`)
      expect(decodeURIComponent(new URL(storedFileURL(azure)!).pathname)).toBe(
        `/sermons/6f1c2a/${name}`,
      )

      // Payload's own file route has encoded it already
      const local = `/api/sermon-audio/file/${encodeURIComponent(name)}`
      expect(local).toBe(`/api/sermon-audio/file/${encoded}`)
      expect(storedFileURL(local)).toBe(local)
      expect(audioRedirectURL(local, storage)).toBe(local)
      expect(storedFileURL(`http://localhost:3000${local}`)).toBe(`http://localhost:3000${local}`)
    }
    expect(storedFileURL(undefined)).toBeUndefined()
    // Half of a UTF-16 pair, which no URL can carry
    expect(storedFileURL(`${storage}/\uD800.mp3`)).toBeUndefined()
  })
})

describe('conditional requests', () => {
  const etag = 'W/"abc"'
  const headers = (init: Record<string, string>) => new Headers(init)

  it('matches the ETag, weakly', () => {
    expect(isNotModified(headers({ 'If-None-Match': 'W/"abc"' }), etag)).toBe(true)
    expect(isNotModified(headers({ 'If-None-Match': '"x", "abc"' }), etag)).toBe(true)
    expect(isNotModified(headers({ 'If-None-Match': '*' }), etag)).toBe(true)
    expect(isNotModified(headers({ 'If-None-Match': '"abd"' }), etag)).toBe(false)
    expect(isNotModified(headers({}), etag)).toBe(false)
  })

  it('ignores If-Modified-Since, which can miss a change to the feed', () => {
    const since = 'Tue, 09 Apr 2099 12:00:00 GMT'
    expect(isNotModified(headers({ 'If-Modified-Since': since }), etag)).toBe(false)
    expect(
      isNotModified(headers({ 'If-None-Match': '"old"', 'If-Modified-Since': since }), etag),
    ).toBe(false)
    expect(
      isNotModified(headers({ 'If-None-Match': '"abc"', 'If-Modified-Since': 'garbage' }), etag),
    ).toBe(true)
  })
})

describe('with the database', () => {
  let payload: Payload
  let stop: () => Promise<void>
  // Hooks would otherwise ask Next.js to revalidate pages
  const context = { disableRevalidate: true }
  // The recording of a draft sermon
  let draftAudio: number
  // Each recording's public id, by file name
  const publicIds: Record<string, string> = {}

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('podcast'))

    const speaker = await payload.create({
      collection: 'speakers',
      data: { name: 'William Brown', slug: 'william-brown' },
      context,
    })
    const series = await payload.create({
      collection: 'series',
      data: { title: 'John', slug: 'john' },
      context,
    })
    // Straight into the database: a real upload would store a file and fetch it for its length.
    // With the public id the field's hook would give it.
    const now = new Date().toISOString()
    const audio = async (filename: string) => {
      publicIds[filename] = globalThis.crypto.randomUUID()
      return (
        await payload.db.create({
          collection: 'sermon-audio',
          data: {
            filename,
            publicId: publicIds[filename],
            filesize: 1000,
            mimeType: 'audio/mpeg',
            duration: 60,
            createdAt: now,
            updatedAt: now,
          },
        })
      ).id as number
    }
    const shared = await audio('shared.mp3')

    const sermon = async (
      title: string,
      date: string,
      data: Partial<Sermon>,
      status: 'published' | 'draft' = 'published',
      writeContext: Record<string, unknown> = context,
    ) => {
      await payload.create({
        collection: 'sermons',
        data: { title, date, slug: date.slice(0, 13), _status: status, ...data },
        draft: status === 'draft',
        context: writeContext,
      })
    }
    await sermon('morning', '2024-01-07T16:00:00Z', {
      audio: await audio('morning.mp3'),
      speaker: speaker.id,
      series: series.id,
    })
    await sermon('sunday school', '2024-01-07T14:45:00Z', {
      service: 'sunday-school',
      audio: await audio('ss.mp3'),
    })
    await sermon('no audio', '2024-01-08T16:00:00Z', {})
    draftAudio = await audio('draft.mp3')
    await sermon('draft', '2024-01-09T16:00:00Z', { audio: draftAudio }, 'draft')
    // A recording no sermon uses
    await audio('unused.mp3')
    // Two sermons with one recording: editors can't publish that, but the old site had some and
    // the import keeps them
    await sermon('shared older', '2024-01-10T16:00:00Z', { audio: shared })
    await sermon(
      'shared newer',
      '2024-01-11T16:00:00Z',
      { audio: shared },
      'published',
      importContext(),
    )
    await sermon('next year', `${new Date().getUTCFullYear() + 1}-01-01T16:00:00Z`, {
      audio: await audio('early.mp3'),
    })
  })

  afterAll(async () => {
    await stop?.()
  })

  // Ten seconds of silent MP3: 383 frames (128 kbit/s, 44.1 kHz) of 1152 samples each
  const frame = Buffer.concat([Buffer.from([0xff, 0xfb, 0x90, 0xc4]), Buffer.alloc(413)])
  const mp3 = Buffer.concat(Array<Buffer>(383).fill(frame))

  /**
   * Runs `test` with the files of recordings uploaded through Payload in a folder of the test's
   * own, not public/sermon-audio. The length check fetches the file from the site, which isn't
   * running here, so Payload answers it.
   */
  async function withUploads(test: (siteFetch: MockInstance<typeof fetch>) => Promise<void>) {
    const siteFetch = vi
      .spyOn(globalThis, 'fetch')
      .mockImplementation(async (input, init) =>
        handleEndpoints({ config: payload.config, request: new Request(input, init) }),
      )
    const upload = payload.collections['sermon-audio'].config.upload
    const staticDir = upload.staticDir
    upload.staticDir = mkdtempSync(path.join(os.tmpdir(), 'cbc-sermon-audio-'))
    try {
      await test(siteFetch)
    } finally {
      siteFetch.mockRestore()
      rmSync(upload.staticDir!, { recursive: true, force: true })
      upload.staticDir = staticDir
    }
  }

  it('finds published sermons with recordings, with speaker, series and audio', async () => {
    const { episodes, totalPages } = await findPodcastEpisodes(payload)
    expect(totalPages).toBe(1)
    expect(episodes.map((e) => e.title)).toEqual([
      'next year',
      'shared newer',
      'shared older',
      'morning',
      'sunday school',
    ])
    const morning = episodes.find((e) => e.title === 'morning')!
    expect(morning).toMatchObject({ speaker: 'William Brown', series: 'John', service: 'morning' })
    expect(morning.audio).toEqual({
      id: expect.anything(),
      path: `/sermons/audio/${publicIds['morning.mp3']}.mp3`,
      filename: 'morning.mp3',
      filesize: 1000,
      mimeType: 'audio/mpeg',
      duration: 60,
    })

    const feed = feedOf(episodes)
    // The shared recording's name has no date, so the older sermon keeps it
    expect(items(feed).map((item) => text(item, 'title'))).toEqual([
      'next year',
      'shared older',
      'morning',
      'sunday school',
    ])
  })

  it('has a sermon dated ahead as soon as it’s published, as the sermon lists do', async () => {
    // Drafts and Schedule Publish say when a sermon is out, never its date, so the feed, the
    // lists and the latest sermon all show the same ones
    const { episodes } = await findPodcastEpisodes(payload)
    expect(episodes[0].title).toBe('next year')
    expect(text(items(feedOf(episodes))[0], 'title')).toBe('next year')
    expect((await findLatestSermon(payload))?.title).toBe('next year')
    expect((await findSermons(payload, { page: 1 })).docs[0].title).toBe('next year')
  })

  it('pages through them', async () => {
    const first = await findPodcastEpisodes(payload, { page: 1, limit: 3 })
    const second = await findPodcastEpisodes(payload, { page: 2, limit: 3 })
    expect(first.totalPages).toBe(2)
    expect([...first.episodes, ...second.episodes]).toHaveLength(5)
  })

  it('stores a new sermon’s guid, which saving keeps and a copy doesn’t share', async () => {
    const guid = /^cbc-sermon-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
    const created = await payload.create({
      collection: 'sermons',
      data: { title: 'guid', date: '2024-02-04T16:00:00Z', _status: 'draft' },
      draft: true,
      context,
    })
    expect(created.podcastGuid).toMatch(guid)
    const { episodes } = await findPodcastEpisodes(payload)
    expect(episodes.find((e) => e.title === 'morning')?.podcastGuid).toMatch(guid)

    const saved = await payload.update({
      collection: 'sermons',
      id: created.id,
      data: { title: 'guid renamed', _status: 'draft' },
      draft: true,
      context,
    })
    expect(saved.podcastGuid).toBe(created.podcastGuid)
    const copy = await payload.duplicate({
      collection: 'sermons',
      id: created.id,
      data: { _status: 'draft' },
      context,
    })
    expect(copy.podcastGuid).toMatch(guid)
    expect(copy.podcastGuid).not.toBe(created.podcastGuid)

    // An imported sermon goes on using its old site id, so importing it again keeps its guid
    const imported = await payload.create({
      collection: 'sermons',
      data: { title: 'imported', date: '2024-02-05T16:00:00Z', legacyId: 4512, _status: 'draft' },
      draft: true,
      context: { ...context, ...importContext() },
    })
    expect(imported.podcastGuid ?? undefined).toBeUndefined()
    expect(episodeGuid(imported)).toBe('cbc-sermon-4512')

    for (const { id } of [created, copy, imported]) {
      await payload.delete({ collection: 'sermons', id, context })
    }
  })

  it('gives a new recording a public id, which saving keeps and a copy doesn’t share', async () => {
    await withUploads(async () => {
      // Made by the site, whatever it's sent
      const created = await payload.create({
        collection: 'sermon-audio',
        data: { publicId: 'chosen' },
        file: { data: mp3, mimetype: 'audio/mpeg', name: 'public-id.mp3', size: mp3.length },
        context,
      })
      expect(created.publicId).toMatch(uuid)

      const saved = await payload.update({
        collection: 'sermon-audio',
        id: created.id,
        data: { publicId: 'changed', notADuplicate: true },
        context,
      })
      expect(saved.publicId).toBe(created.publicId)
      const copy = await payload.duplicate({ collection: 'sermon-audio', id: created.id, context })
      expect(copy.publicId).toMatch(uuid)
      expect(copy.publicId).not.toBe(created.publicId)

      for (const { id } of [copy, created]) {
        await payload.delete({ collection: 'sermon-audio', id, context })
      }
    })

    // One saved before there were public ids, edited before the site has started since, gets one
    const now = new Date().toISOString()
    const old = await payload.db.create({
      collection: 'sermon-audio',
      data: {
        filename: 'old.mp3',
        mimeType: 'audio/mpeg',
        duration: 60,
        createdAt: now,
        updatedAt: now,
      },
    })
    const edited = await payload.update({
      collection: 'sermon-audio',
      id: old.id,
      data: { notADuplicate: true },
      context,
    })
    expect(edited.publicId).toMatch(uuid)
    await payload.delete({ collection: 'sermon-audio', id: old.id, context })
  })

  it('gives recordings saved before there were public ids one, as the site starts', async () => {
    const saved = '2020-01-05T15:00:00.000Z'
    const old = await payload.db.create({
      collection: 'sermon-audio',
      data: { filename: 'before.mp3', mimeType: 'audio/mpeg', createdAt: saved, updatedAt: saved },
    })
    expect(sermonAudioPath(old)).toBeUndefined()

    await givePublicIdsToOldRecordings(payload)
    const { docs } = await payload.find({
      collection: 'sermon-audio',
      depth: 0,
      pagination: false,
    })
    const stored = Object.fromEntries(docs.map((doc) => [doc.filename, doc]))
    const given = stored['before.mp3'].publicId
    expect(given).toMatch(uuid)
    expect(sermonAudioPath(stored['before.mp3'])).toBe(`/sermons/audio/${given}.mp3`)
    // Not an edit: it was last changed when it was
    expect(Date.parse(stored['before.mp3'].updatedAt)).toBe(Date.parse(saved))
    // The rest keep theirs
    for (const [filename, publicId] of Object.entries(publicIds)) {
      expect(stored[filename]?.publicId, filename).toBe(publicId)
    }

    // A failure doesn't stop the site starting: the next start tries again
    const find = vi.spyOn(payload.db, 'find').mockRejectedValueOnce(new Error('Unreachable'))
    const logged = vi.spyOn(payload.logger, 'error').mockImplementation(() => {})
    try {
      await expect(givePublicIdsToOldRecordings(payload)).resolves.toBeUndefined()
      expect(logged).toHaveBeenCalledOnce()
    } finally {
      find.mockRestore()
      logged.mockRestore()
    }
    await payload.delete({ collection: 'sermon-audio', id: old.id, context })
  })

  it('serves the feed, and 304 when the app already has it', async () => {
    const { GET } = await import('@/app/(frontend)/podcast.xml/route')
    const res = await GET(new Request('http://localhost/podcast.xml'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8')
    expect(res.headers.get('cache-control')).toBe('public, max-age=300')
    const etag = res.headers.get('etag')!
    const lastModified = res.headers.get('last-modified')!
    expect(etag).toMatch(/^W\/"[\w-]+"$/)
    expect(Date.parse(lastModified)).toBeGreaterThan(0)

    // With the one dated next year, without the newer sermon sharing a recording
    const doc = parse(await res.text())
    expect(items(doc)).toHaveLength(4)
    expect(doc.getElementsByTagName('enclosure')[0].getAttribute('url')).toBe(
      `${getServerSideURL()}/sermons/audio/${publicIds['early.mp3']}.mp3`,
    )
    expect(doc.getElementsByTagName('atom:link')[0].getAttribute('href')).toBe(
      `${getServerSideURL()}/podcast.xml`,
    )

    const again = await GET(
      new Request('http://localhost/podcast.xml', { headers: { 'If-None-Match': etag } }),
    )
    expect(again.status).toBe(304)
    expect(again.headers.get('etag')).toBe(etag)
    expect(await again.text()).toBe('')

    // Only the ETag counts
    const since = await GET(
      new Request('http://localhost/podcast.xml', {
        headers: { 'If-Modified-Since': lastModified },
      }),
    )
    expect(since.status).toBe(200)
    expect(items(parse(await since.text()))).toHaveLength(4)
  })

  it('sends the changed feed even when its Last-Modified stays the same', async () => {
    const { GET } = await import('@/app/(frontend)/podcast.xml/route')
    const before = await GET(new Request('http://localhost/podcast.xml'))
    const etag = before.headers.get('etag')!
    const lastModified = before.headers.get('last-modified')!

    // Unpublishing a sermon that wasn't the latest edited changes the feed but not its date
    const {
      docs: [morning],
    } = await payload.find({ collection: 'sermons', where: { title: { equals: 'morning' } } })
    await payload.update({
      collection: 'sermons',
      id: morning.id,
      data: { _status: 'draft' },
      context,
    })
    try {
      const conditions: Record<string, string>[] = [
        { 'If-Modified-Since': lastModified },
        { 'If-None-Match': etag },
      ]
      for (const headers of conditions) {
        const res = await GET(new Request('http://localhost/podcast.xml', { headers }))
        expect(res.status).toBe(200)
        expect(res.headers.get('last-modified')).toBe(lastModified)
        expect(res.headers.get('etag')).not.toBe(etag)
        const titles = items(parse(await res.text())).map((item) => text(item, 'title'))
        expect(titles).toEqual(['next year', 'shared older', 'sunday school'])
      }
    } finally {
      await payload.update({
        collection: 'sermons',
        id: morning.id,
        data: { _status: 'published' },
        context,
      })
    }
  })

  it('redirects /sermons/audio/<public id> to the recording', async () => {
    const { GET, HEAD } = await import('@/app/(frontend)/sermons/audio/[file]/route')
    const { episodes } = await findPodcastEpisodes(payload)
    const { audio } = episodes.find((e) => e.title === 'morning')!
    const publicId = publicIds['morning.mp3']
    expect(audio.path).toBe(`/sermons/audio/${publicId}.mp3`)
    const request = (file: string, query = '') =>
      [
        new Request(`http://localhost/sermons/audio/${file}${query}`),
        { params: Promise.resolve({ file }) },
      ] as const

    for (const handler of [GET, HEAD]) {
      const res = await handler(...request(`${publicId}.mp3`))
      expect(res.status).toBe(302)
      expect(res.headers.get('location')).toBe('/api/sermon-audio/file/morning.mp3')
      expect(res.headers.get('cache-control')).toBe('public, max-age=3600')
      expect(await res.text()).toBe('')
    }
    // Whoever typed it in capitals
    const shouted = await GET(...request(`${publicId.toUpperCase()}.MP3`))
    expect(shouted.headers.get('location')).toBe('/api/sermon-audio/file/morning.mp3')

    // Without Azure a download goes to the same file on this site, where the link's download
    // attribute works
    const download = await GET(...request(`${publicId}.mp3`, '?download'))
    expect(download.status).toBe(302)
    expect(download.headers.get('location')).toBe('/api/sermon-audio/file/morning.mp3')
    const draftFile = `${publicIds['draft.mp3']}.mp3`
    expect((await GET(...request(draftFile, '?download'))).status).toBe(404)

    // The draft sermon does use its recording; only the published check turns it away
    const usingDraftAudio = await payload.find({
      collection: 'sermons',
      where: { audio: { equals: draftAudio } },
      depth: 0,
    })
    expect(usingDraftAudio.docs.map((doc) => doc.title)).toEqual(['draft'])

    for (const file of [
      // Its id in the database, which is no address
      `${audio.id}.mp3`,
      '999999.mp3',
      'abcdef.mp3',
      `${globalThis.crypto.randomUUID()}.mp3`,
      `${publicId}.wav`,
      `${publicId}`,
      '../x.mp3',
      'a$b.mp3',
      // Not heard before its sermon is published, nor when no sermon uses it
      draftFile,
      `${publicIds['unused.mp3']}.mp3`,
    ]) {
      expect((await GET(...request(file))).status, file).toBe(404)
    }
  })

  it('stores, measures and serves recordings whose names have "#" or "%" in them', async () => {
    // Payload's REST API, as a visitor's browser calls it
    const api = (url: string) =>
      handleEndpoints({ config: payload.config, request: new Request(new URL(url, BASE)) })

    await withUploads(async (siteFetch) => {
      for (const name of ['Sermon #3.mp3', '100% Grace.mp3', 'a b.mp3']) {
        const doc = await payload.create({
          collection: 'sermon-audio',
          data: {},
          file: { data: mp3, mimetype: 'audio/mpeg', name, size: mp3.length },
          context,
        })
        // Payload's own file route, with the name encoded once
        expect(doc.url).toBe(`/api/sermon-audio/file/${encodeURIComponent(name)}`)
        expect(storedFileURL(doc.url)).toBe(doc.url)
        // Measured from the file, fetched without signing in
        expect(siteFetch).toHaveBeenLastCalledWith(`${getServerSideURL()}${doc.url}`, {
          signal: expect.any(AbortSignal),
        })
        expect(doc.duration).toBe(10)

        // Anyone can play it, as from the public container
        const file = await api(doc.url!)
        expect(file.status, name).toBe(200)
        expect(Buffer.from(await file.arrayBuffer()).equals(mp3)).toBe(true)
        // But not look it up or list recordings, which would show unpublished sermons'
        expect((await api(`/api/sermon-audio/${doc.id}`)).status).toBe(403)
        expect((await api('/api/sermon-audio')).status).toBe(403)

        await payload.delete({ collection: 'sermon-audio', id: doc.id, context })
      }
    })
  })

  it('lists published sermons in the sitemap', async () => {
    const { GET } = await import('@/app/(frontend)/(sitemaps)/sermons-sitemap.xml/route')
    const sitemap = await (await GET()).text()
    const { docs } = await payload.find({ collection: 'sermons', draft: true, pagination: false })
    const draft = docs.find((doc) => doc.title === 'draft')!
    const published = docs.filter((doc) => doc._status === 'published')

    expect(published).toHaveLength(6)
    // The sermons themselves, after the list pages
    expect(sitemap.match(/<loc>[^<]*\/sermons\/\d{4}-\d{2}-\d{2}-/g)).toHaveLength(6)
    for (const doc of published) expect(sitemap).toContain(`/sermons/${doc.slug}</loc>`)
    expect(sitemap).not.toContain(`/sermons/${draft.slug}<`)
  })

  it('refreshes the cached feed and sitemap at least hourly', async () => {
    // The importer turns revalidation off, so the cache must expire on its own as well
    await import('@/app/(frontend)/podcast.xml/route')
    await import('@/app/(frontend)/(sitemaps)/sermons-sitemap.xml/route')
    expect(cacheCalls.map((o) => o.keys?.[0])).toEqual(
      expect.arrayContaining(['podcast-episodes', expect.stringMatching(/sitemap/)]),
    )
    // The feed's and the sitemap's, not those of modules the config loads (the calendar refresh's)
    const routes = cacheCalls.filter(({ keys }) =>
      /^podcast-episodes$|sitemap/.test(keys?.[0] ?? ''),
    )
    expect(routes.length).toBeGreaterThanOrEqual(2)
    for (const { opts } of routes) {
      expect(opts).toMatchObject({ tags: expect.arrayContaining(['sermons']), revalidate: 3600 })
    }
  })
})
