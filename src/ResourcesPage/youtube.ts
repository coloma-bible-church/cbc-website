// The Resources page's YouTube helpers. No Payload here.

// A video's id: 11 letters, digits, - and _
const VIDEO_ID = /^[\w-]{11}$/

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
