/**
 * What the Contact page says until an editor publishes the Contact page global: its fields'
 * default values in the admin, and what visitors see before the first publish. No Payload here, so
 * the frontend and the tests can use it. The address, phone number, email address and service
 * times aren't here: they come from Site settings.
 */
export const CONTACT_DEFAULTS = {
  // As the menu's link and the page's title say
  hero: { heading: 'Contact' },
  body: {
    intro:
      'We’d love to hear from you. Call or email the church office, or come see us on a Sunday.',
    note: 'Pastor William Brown is glad to meet with you. Call the church office to set up a time.',
  },
}

/** Used for search results and shared links when an editor leaves the description empty */
export const CONTACT_DESCRIPTION =
  'How to reach Coloma Bible Church: our address and directions, phone number, email and service times.'
