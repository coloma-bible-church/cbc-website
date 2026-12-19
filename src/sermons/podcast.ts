import type { FieldHook, Payload } from 'payload'

import type { Sermon, SermonAudio } from '@/payload-types'
import { curlyQuotes } from '@/utilities/typography'

import { NEWEST_FIRST } from './order'
import type { PodcastConfig } from './podcastConfig'
import { recordingDate } from './recordingDate'
import { localDate } from './services'
import { sermonAudioPath, sermonPath, storedFileURL } from './urls'

/** What the feed needs from a sermon. Kept small, because the whole list is cached. */
export type PodcastEpisode = Pick<Sermon, 'id' | 'title' | 'slug' | 'date' | 'updatedAt'> &
  Partial<Pick<Sermon, 'legacyId' | 'podcastGuid' | 'service' | 'description' | 'passageLabel'>> & {
    speaker?: string | null
    series?: string | null
    audio: Pick<SermonAudio, 'id' | 'publicId' | 'filename' | 'filesize' | 'mimeType' | 'duration'>
  }

type SermonWithAudio = Pick<Sermon, 'id' | 'title' | 'slug' | 'date' | 'updatedAt'> &
  Partial<
    Pick<
      Sermon,
      | 'legacyId'
      | 'podcastGuid'
      | 'service'
      | 'description'
      | 'passageLabel'
      | 'speaker'
      | 'series'
      | 'audio'
    >
  >

/**
 * A sermon (with its speaker, series and audio populated) as an episode, if it has a recording
 * with an address
 */
export function toPodcastEpisode(sermon: SermonWithAudio): PodcastEpisode | undefined {
  const { audio, speaker, series } = sermon
  // An id rather than a document means the recording was deleted. One without a public id has no
  // address until the site gives it one as it starts (sermonAudioPath).
  if (!audio || typeof audio !== 'object' || !audio.publicId) return undefined
  return {
    id: sermon.id,
    legacyId: sermon.legacyId,
    podcastGuid: sermon.podcastGuid,
    title: sermon.title,
    slug: sermon.slug,
    date: sermon.date,
    service: sermon.service,
    description: sermon.description,
    passageLabel: sermon.passageLabel,
    speaker: speaker && typeof speaker === 'object' ? speaker.name : undefined,
    series: series && typeof series === 'object' ? series.title : undefined,
    updatedAt: sermon.updatedAt,
    audio: {
      id: audio.id,
      publicId: audio.publicId,
      filename: audio.filename,
      filesize: audio.filesize,
      mimeType: audio.mimeType,
      duration: audio.duration,
    },
  }
}

/**
 * One page of published sermons that have a recording, newest first. Paged so each page fits in
 * Next.js's data cache, which skips entries over 2 MB.
 */
export async function findPodcastEpisodes(
  payload: Payload,
  { page = 1, limit = 250 }: { page?: number; limit?: number } = {},
): Promise<{ episodes: PodcastEpisode[]; totalPages: number }> {
  const { docs, totalPages } = await payload.find({
    collection: 'sermons',
    overrideAccess: false,
    draft: false,
    depth: 1,
    page,
    limit,
    sort: NEWEST_FIRST,
    where: {
      and: [{ _status: { equals: 'published' } }, { audio: { exists: true } }],
    },
    select: {
      title: true,
      slug: true,
      date: true,
      updatedAt: true,
      legacyId: true,
      podcastGuid: true,
      service: true,
      description: true,
      passageLabel: true,
      speaker: true,
      series: true,
      audio: true,
    },
    populate: {
      speakers: { name: true },
      series: { title: true },
      'sermon-audio': {
        publicId: true,
        filename: true,
        filesize: true,
        mimeType: true,
        duration: true,
      },
    },
  })
  return { episodes: docs.flatMap((doc) => toPodcastEpisode(doc) ?? []), totalPages }
}

// Characters XML 1.0 doesn't allow (control characters other than tab and line breaks, unpaired
// surrogates and noncharacters), which would make the whole feed unreadable
const INVALID_XML = /[^\P{Cc}\t\n\r]|\p{Cs}|\p{Noncharacter_Code_Point}/gu

const XML_ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&apos;',
}

/** Text that's safe as XML element content or an attribute value */
function xml(text: string | number): string {
  return String(text)
    .replace(INVALID_XML, '')
    .replace(/[&<>"']/g, (c) => XML_ENTITIES[c])
}

/** HTML wrapped in CDATA, split wherever the HTML itself contains "]]>" */
function cdata(html: string): string {
  return `<![CDATA[${html.replace(INVALID_XML, '').replaceAll(']]>', ']]]]><![CDATA[>')}]]>`
}

/**
 * Plain text as HTML. Podcast apps read descriptions as HTML, so "<" and "&" in the text must be
 * escaped for HTML as well as XML. Blank lines become paragraphs, other line breaks <br>.
 */
function textToHtml(text: string): string {
  const paragraphs = text
    .replace(/\r\n?/g, '\n')
    .trim()
    .split(/\n\s*\n/)
    .map((p) =>
      p
        .trim()
        .replace(/[&<>]/g, (c) => XML_ENTITIES[c])
        .replace(/\s*\n\s*/g, '<br>'),
    )
  return paragraphs.length > 1 ? paragraphs.map((p) => `<p>${p}</p>`).join('') : paragraphs[0]
}

/**
 * Identifies the episode to podcast apps forever: changing it makes them treat it as new. The
 * sermon's stored guid if it has one (newEpisodeGuid); otherwise imported sermons use their old
 * site's id, so importing one again doesn't change it, and the rest their id, as it was when the
 * site ran on MongoDB. Moving to another database gives sermons new ids, so the move stores each
 * sermon's guid, as this gives it before the move, in podcastGuid.
 */
export const episodeGuid = (episode: Pick<PodcastEpisode, 'id' | 'legacyId' | 'podcastGuid'>) =>
  episode.podcastGuid || `cbc-sermon-${episode.legacyId ?? episode.id}`

/**
 * A new sermon's guid, stored as it's created (the sermons' podcastGuid field), so it never
 * depends on the sermon's id: PostgreSQL numbers sermons 1, 2, 3, as the old site did, so a new
 * sermon's id can be an imported one's old site id. Imported sermons go on using that id.
 */
export const newEpisodeGuid: FieldHook = ({ value, operation, siblingData }) =>
  operation === 'create' && !value && siblingData?.legacyId == null
    ? `cbc-sermon-${globalThis.crypto.randomUUID()}`
    : value

/** The sermon's description, or one made from its details (Spotify requires a description) */
export function episodeDescription(episode: PodcastEpisode, config: PodcastConfig): string {
  const description = episode.description?.trim()
  if (description) return description
  const kind = episode.service === 'sunday-school' ? 'A Sunday School lesson' : 'A sermon'
  const details = [
    episode.passageLabel && ` on ${episode.passageLabel}`,
    episode.speaker && ` by ${curlyQuotes(episode.speaker)}`,
    episode.series && `, part of the series ${curlyQuotes(episode.series)}`,
  ]
    .filter(Boolean)
    .join('')
  const text = `${kind}${details || ` from ${config.author}`}`
  return /[.!?]$/.test(text) ? text : `${text}.`
}

const audioType = (audio: PodcastEpisode['audio']) =>
  /mp4|m4a/i.test(audio.mimeType ?? '') || /\.m4a$/i.test(audio.filename ?? '')
    ? 'audio/x-m4a'
    : 'audio/mpeg'

// Ids increase over time on both databases (SQLite's numbers, MongoDB's ObjectIds)
const idOrder = (id: PodcastEpisode['id']) => String(id).padStart(24, '0')

const newestFirst = (a: PodcastEpisode, b: PodcastEpisode) =>
  Date.parse(b.date) - Date.parse(a.date) || (idOrder(b.id) > idOrder(a.id) ? 1 : -1)

/**
 * Which of several sermons sharing a recording keeps it in the feed (`sharing` is newest first).
 * The old site sometimes gave a newer sermon an older recording by mistake, so the sermon preached
 * on the date in the file's name keeps it; failing that, the oldest, which had it first.
 */
function recordingOwner(sharing: PodcastEpisode[]): PodcastEpisode {
  if (sharing.length === 1) return sharing[0]
  const recorded = recordingDate(sharing[0].audio.filename ?? '')
  const preached = recorded ? sharing.filter((e) => localDate(e.date) === recorded) : []
  return preached.length === 1 ? preached[0] : sharing[sharing.length - 1]
}

/** Newest first, each recording once */
function feedEpisodes(episodes: PodcastEpisode[]): PodcastEpisode[] {
  const sorted = [...episodes].sort(newestFirst)
  const byRecording = new Map<string, PodcastEpisode[]>()
  for (const episode of sorted) {
    const key = String(episode.audio.id)
    byRecording.set(key, [...(byRecording.get(key) ?? []), episode])
  }
  const owners = new Set([...byRecording.values()].map(recordingOwner))
  return sorted.filter((episode) => owners.has(episode))
}

/** Sermons dated ahead (uploaded before they're preached) wait until their date */
export const releasedEpisodes = (episodes: PodcastEpisode[], now = new Date()) =>
  episodes.filter((episode) => Date.parse(episode.date) <= now.getTime())

/** When the feed's content last changed: the most recently updated sermon */
export function feedLastModified(episodes: PodcastEpisode[]): Date | undefined {
  const latest = Math.max(...episodes.map((e) => Date.parse(e.updatedAt)).filter(Boolean))
  return Number.isFinite(latest) ? new Date(latest) : undefined
}

const element = (name: string, text: string | number) => `<${name}>${xml(text)}</${name}>`

function itemXml(episode: PodcastEpisode, config: PodcastConfig, baseURL: string): string {
  const { audio } = episode
  const audioPath = sermonAudioPath(audio)
  // A recording without an address yet can't be an episode, as in toPodcastEpisode
  if (!audioPath) return ''
  const lines = [
    // Titles and names as the site shows them
    element('title', curlyQuotes(episode.title)),
    element('link', `${baseURL}${sermonPath(episode)}`),
    `<guid isPermaLink="false">${xml(episodeGuid(episode))}</guid>`,
    // RFC 2822 with a numeric zone, which validators prefer to "GMT"
    element('pubDate', new Date(episode.date).toUTCString().replace(/GMT$/, '+0000')),
    `<description>${cdata(textToHtml(episodeDescription(episode, config)))}</description>`,
    `<enclosure url="${xml(`${baseURL}${audioPath}`)}" length="${Math.round(audio.filesize ?? 0)}" type="${audioType(audio)}"/>`,
    audio.duration ? element('itunes:duration', Math.round(audio.duration)) : '',
    element('itunes:explicit', String(config.explicit)),
    '<itunes:episodeType>full</itunes:episodeType>',
    episode.speaker ? element('podcast:person', curlyQuotes(episode.speaker)) : '',
  ].filter(Boolean)
  return `<item>\n${lines.map((line) => `      ${line}`).join('\n')}\n    </item>`
}

/**
 * The podcast's RSS feed, for Apple Podcasts, Spotify and other apps. `selfURL` is the address
 * the feed is being served from.
 */
export function buildPodcastFeed({
  episodes,
  config,
  baseURL: siteURL,
  selfURL,
}: {
  episodes: PodcastEpisode[]
  config: PodcastConfig
  baseURL: string
  selfURL?: string
}): string {
  const baseURL = siteURL.replace(/\/+$/, '')
  const link = `${baseURL}/sermons`
  const image = config.image?.startsWith('/') ? `${baseURL}${config.image}` : config.image
  const { category } = config

  const channel = [
    element('title', config.title),
    element('link', link),
    element('description', config.description),
    element('language', config.language),
    element('copyright', config.copyright),
    `<atom:link href="${xml(selfURL ?? `${baseURL}/podcast.xml`)}" rel="self" type="application/rss+xml"/>`,
    element('itunes:author', config.author),
    `<itunes:owner>${element('itunes:name', config.owner.name)}${element('itunes:email', config.owner.email)}</itunes:owner>`,
    image ? `<itunes:image href="${xml(image)}"/>` : '',
    image
      ? `<image>${element('url', image)}${element('title', config.title)}${element('link', link)}</image>`
      : '',
    category.subcategory
      ? `<itunes:category text="${xml(category.name)}"><itunes:category text="${xml(category.subcategory)}"/></itunes:category>`
      : `<itunes:category text="${xml(category.name)}"/>`,
    element('itunes:explicit', String(config.explicit)),
    element('itunes:type', config.type),
    element('podcast:guid', config.guid),
    `<podcast:locked owner="${xml(config.owner.email)}">yes</podcast:locked>`,
    ...feedEpisodes(episodes).map((episode) => itemXml(episode, config, baseURL)),
  ].filter(Boolean)

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:itunes="http://www.itunes.com/dtds/podcast-1.0.dtd" xmlns:podcast="https://podcastindex.org/namespace/1.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:content="http://purl.org/rss/1.0/modules/content/">',
    '  <channel>',
    ...channel.map((line) => `    ${line}`),
    '  </channel>',
    '</rss>',
    '',
  ].join('\n')
}

/**
 * Whether the client's copy is still current, from its If-None-Match header. If-Modified-Since
 * is ignored: the feed's Last-Modified (the latest sermon edit) can stay put or go back while the
 * feed changes, as when a sermon dated ahead comes out or the latest edited one is unpublished.
 * The ETag is a hash of the feed itself, so it always tells.
 */
export function isNotModified(headers: Headers, etag: string): boolean {
  const ifNoneMatch = headers.get('if-none-match')
  if (!ifNoneMatch) return false
  // Weak comparison: W/"x" and "x" match
  const opaque = (tag: string) => tag.trim().replace(/^W\//, '')
  return ifNoneMatch.split(',').some((tag) => tag.trim() === '*' || opaque(tag) === opaque(etag))
}

/**
 * Where /sermons/audio/<public id> may send a listener: the recording's URL if it's in the audio
 * storage container (over https), or a path on this site when files are stored locally. Anything
 * else gets a 404, so a bad record can't turn the site into a redirect to somewhere else.
 */
export function audioRedirectURL(
  storedURL: string | null | undefined,
  storageURL: string | undefined,
): string | undefined {
  // Encoded first, so a "#" or "%" in the file name stays part of its path
  const url = storedFileURL(storedURL)
  if (!url) return undefined
  try {
    if (url.startsWith('/')) {
      // Rules out "//host" and "/\host", which browsers treat as another site
      const site = 'http://site.invalid'
      const target = new URL(url, site)
      return target.origin === site ? `${target.pathname}${target.search}` : undefined
    }
    if (!storageURL) return undefined
    const target = new URL(url)
    const storage = new URL(storageURL)
    const ok =
      target.protocol === 'https:' &&
      storage.protocol === 'https:' &&
      target.host === storage.host &&
      !target.username &&
      !target.password &&
      target.pathname.startsWith(storage.pathname.replace(/\/*$/, '/'))
    return ok ? target.href : undefined
  } catch {
    return undefined
  }
}
