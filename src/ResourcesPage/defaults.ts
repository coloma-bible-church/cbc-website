/**
 * What the Resources page says until an editor publishes the Resources page global: its fields'
 * default values in the admin, and what visitors see before the first publish. No Payload here, so
 * the frontend and the tests can use it.
 */
export const RESOURCES_DEFAULTS = {
  hero: { heading: 'Resources' },
  hymns: { heading: 'New Hymns' },
  bulletins: { heading: 'Latest Bulletins' },
}

/** Used for search results and shared links when an editor leaves the description empty */
export const RESOURCES_DESCRIPTION =
  'New hymns to learn and the latest weekly bulletins from Coloma Bible Church.'
