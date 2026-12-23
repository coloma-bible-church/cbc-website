import type { Breadcrumb } from '@/components/Breadcrumbs'
import type { SermonAudio } from '@/payload-types'
import { formatMinutes } from '@/utilities/format'
import type { Service } from './services'
import { fileInUse } from './sound/inUse'

/**
 * The site's own address for a recording, which redirects to wherever the file is stored. Links
 * and the podcast feed use it, so recordings can move hosts without breaking subscribers' feeds.
 * Made from its public id (recordingPublicId), never its id, which moving to another database
 * changes. Ends in the extension of the file in use (fileInUse), which some podcast apps rely on;
 * either extension goes on working. Nothing for a recording
 * saved before there were public ids, until the site gives it one as it starts.
 */
export function sermonAudioPath(
  audio: Pick<SermonAudio, 'publicId' | 'filename'> &
    Partial<Pick<SermonAudio, 'sound' | 'cleaned'>>,
): string | undefined {
  if (!audio.publicId) return undefined
  return `/sermons/audio/${audio.publicId}${fileInUse(audio).extension}`
}

/** ".m4a" or ".mp3": the extension the site gives a recording */
export const audioExtension = (filename?: string | null) =>
  /\.(m4a|mp4)$/i.test(filename ?? '') ? '.m4a' : '.mp3'

/**
 * A stored file's URL with its path percent-encoded once. The audio storage plugin builds
 * "<account URL>/<container>/<file name>" without encoding the name, so a "#" or "%" in it would
 * break the link. Payload's own file route (/api/<collection>/file/<name>, relative unless a
 * server URL is configured) encodes the name already, so it's left alone.
 */
export function storedFileURL(url: string | null | undefined): string | undefined {
  if (!url) return undefined
  const [, origin, path = ''] = /^([a-z][\w+.-]*:\/\/[^/]*)(.*)$/i.exec(url) ?? []
  if (!origin || /^\/api\/[^/]+\/file\//.test(path)) return url
  try {
    return origin + path.split('/').map(encodeURIComponent).join('/')
  } catch {
    // A lone surrogate, which no URL can carry
    return undefined
  }
}

export const sermonPath = (sermon: { slug?: string | null }) => `/sermons/${sermon.slug}`
export const seriesPath = (series: { slug?: string | null }) => `/sermons/series/${series.slug}`
export const speakerPath = (speaker: { slug?: string | null }) =>
  `/sermons/speakers/${speaker.slug}`
export const servicePath = (service: Service) => `/sermons/services/${service}`

/** The Sermons page: the latest sermon, then all of them, searchable */
export const SERMONS_PATH = '/sermons'

/** The first step of every sermon page's breadcrumb trail */
export const SERMONS_CRUMB: Breadcrumb = { href: SERMONS_PATH, label: 'Sermons' }

// The lists of the series, speakers and services that have sermons
export const SERIES_LIST_PATH = '/sermons/series'
export const SPEAKERS_LIST_PATH = '/sermons/speakers'
export const SERVICES_LIST_PATH = '/sermons/services'

/** "45 min", "1 hr 5 min" */
export function formatDuration(seconds?: number | null): string | undefined {
  if (!seconds) return undefined
  return formatMinutes(Math.round(seconds / 60))
}
