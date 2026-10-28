export type PodcastConfig = {
  title: string
  description: string
  author: string
  /** Public in the feed; Apple and Spotify send ownership verification codes here */
  owner: { name: string; email: string }
  language: string
  /** One of Apple's categories, with an optional subcategory */
  category: { name: string; subcategory?: string }
  explicit: boolean
  type: 'episodic' | 'serial'
  copyright: string
  /** Absolute URL or a path on this site */
  image?: string
  /** Where directories are told to find the feed */
  feedUrl: string
  /** The Podcasting 2.0 podcast:guid, which identifies the show even if the feed moves */
  guid: string
}

export const PODCAST: PodcastConfig = {
  title: 'Coloma Bible Church Sermons',
  description: 'Sermons and Sunday School lessons from Coloma Bible Church in Coloma, Michigan.',
  author: 'Coloma Bible Church',
  owner: { name: 'Coloma Bible Church', email: 'webmaster@colomabible.org' },
  language: 'en-us',
  category: { name: 'Religion & Spirituality', subcategory: 'Christianity' },
  explicit: false,
  type: 'episodic',
  copyright: 'Coloma Bible Church',
  // No artwork yet. Apple and Spotify need a square JPEG or PNG of 1400–3000 px before the feed
  // can be submitted; set this to its URL or a path under public/ once one exists. Give each new
  // version a new file name, as apps cache artwork by its URL.
  image: undefined,
  feedUrl: 'https://colomabible.org/podcast.xml',
  // UUIDv5 of the feed URL without its scheme ("colomabible.org/podcast.xml") in the Podcasting 2.0
  // namespace. Hard-coded so it never changes, even if the feed moves.
  guid: 'd2e34de4-d319-5430-969f-b6c16c33810e',
}
