/**
 * What the Sermons page says until an editor publishes the Sermons page global: its fields'
 * default values in the admin, and what visitors see before the first publish. No Payload here, so
 * the frontend and the tests can use it. The sermons, the search and the filters come from Sermons.
 */
export const SERMONS_DEFAULTS = {
  hero: { heading: 'Listen Now' },
  // The design's sentence went on ("Our messages consist of…"); the church may add to it
  latest: { heading: 'Latest Sermon', intro: 'Listen to our latest sermon here.' },
  // The design has no words under the archive's heading; an editor may add some
  archive: { heading: 'Sermon Archive' },
}

/** Used for search results and shared links when an editor leaves the description empty */
export const SERMONS_DESCRIPTION =
  'Listen to sermons preached at Coloma Bible Church, by series, speaker or passage.'
