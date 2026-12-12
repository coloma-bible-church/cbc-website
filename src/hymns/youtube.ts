// YouTube addresses, as editors paste them. No Payload here, so the frontend can use it too.

// youtube.com, www., m. and music.youtube.com; youtu.be
const WATCH_HOSTS = new Set([
  'youtube.com',
  'www.youtube.com',
  'm.youtube.com',
  'music.youtube.com',
])
const SHORT_HOST = 'youtu.be'
// A video's id: 11 letters, digits, - and _
const VIDEO_ID = /^[\w-]{11}$/

function parse(value?: string | null): URL | null {
  const text = (value ?? '').trim()
  if (!text || /\s/.test(text)) return null
  try {
    return new URL(text)
  } catch {
    return null
  }
}

/**
 * The id of the video at a YouTube address: youtube.com/watch?v=<id>, youtu.be/<id> or
 * youtube.com/shorts/<id>, on the www., m. and music. hosts too. Only https. Nothing for anything
 * else.
 */
export function youtubeId(value?: string | null): string | null {
  const url = parse(value)
  if (!url || url.protocol !== 'https:' || url.username || url.password || url.port) return null
  const host = url.hostname.toLowerCase()
  let id: string | null | undefined
  if (host === SHORT_HOST) {
    id = url.pathname.split('/')[1]
  } else if (WATCH_HOSTS.has(host)) {
    const [, first, second] = url.pathname.split('/')
    if (first === 'watch') id = url.searchParams.get('v')
    else if (first === 'shorts') id = second
  }
  return id && VIDEO_ID.test(id) ? id : null
}

/** Whether an address is a YouTube video's */
export const isYouTubeUrl = (value?: string | null): boolean => youtubeId(value) !== null

/** What an editor sees when the address isn't a YouTube video's */
export const YOUTUBE_URL_ERROR =
  'Paste the video’s address from YouTube, like https://www.youtube.com/watch?v=…'

/**
 * A video's thumbnail on YouTube's image host. hqdefault exists for every public video; it's 4:3
 * with black bars above and below, which a 16:9 box with object-cover crops away. Only an id of the
 * right shape gets an address, so it can't be bent into another one.
 */
export function youtubeThumbnailUrl(id: string): string | null {
  return VIDEO_ID.test(id) ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null
}

/** The privacy-enhanced player's address for a video, playing at once */
export function youtubeEmbedUrl(id: string): string | null {
  return VIDEO_ID.test(id)
    ? `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`
    : null
}
