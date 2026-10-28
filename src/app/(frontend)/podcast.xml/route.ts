import { createHash } from 'crypto'
import { getPayload } from 'payload'
import config from '@payload-config'
import { unstable_cache } from 'next/cache'

import { SERMONS_TAG } from '@/collections/Sermons/hooks/revalidateSermon'
import {
  buildPodcastFeed,
  feedLastModified,
  findPodcastEpisodes,
  isNotModified,
  releasedEpisodes,
} from '@/sermons/podcast'
import { PODCAST } from '@/sermons/podcastConfig'
import { getServerSideURL } from '@/utilities/getURL'

// Cached a page of sermons at a time: Next.js doesn't cache entries over 2 MB, which the whole
// list of about a thousand could reach. Changes clear it by tag; the hourly refresh catches any
// that don't, such as the importer's, which turns revalidation off.
const getEpisodePage = unstable_cache(
  async (page: number) => findPodcastEpisodes(await getPayload({ config }), { page }),
  ['podcast-episodes'],
  { tags: [SERMONS_TAG], revalidate: 3600 },
)

export async function GET(request: Request): Promise<Response> {
  const first = await getEpisodePage(1)
  const rest = await Promise.all(
    Array.from({ length: Math.max(0, first.totalPages - 1) }, (_, i) => getEpisodePage(i + 2)),
  )
  // Filtered here rather than in the query, so a sermon appears when its date comes without
  // anything clearing the cache
  const episodes = releasedEpisodes([first, ...rest].flatMap((page) => page.episodes))

  const body = buildPodcastFeed({ episodes, config: PODCAST, baseURL: getServerSideURL() })
  const lastModified = feedLastModified(episodes)
  const headers: Record<string, string> = {
    'Cache-Control': 'public, max-age=300',
    // Weak, because the server may compress the body on its way out
    ETag: `W/"${createHash('sha256').update(body).digest('base64url')}"`,
  }
  // For information only: conditional requests go by the ETag
  if (lastModified) headers['Last-Modified'] = lastModified.toUTCString()

  // Podcast apps check the feed often; most checks find nothing new
  if (isNotModified(request.headers, headers.ETag)) {
    return new Response(null, { status: 304, headers })
  }
  return new Response(body, {
    headers: { ...headers, 'Content-Type': 'application/rss+xml; charset=utf-8' },
  })
}
