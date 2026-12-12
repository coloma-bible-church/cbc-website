/**
 * What the home page says until an editor publishes the Home page global: its fields' default
 * values in the admin, and what visitors see before the first publish. No Payload here, so the
 * frontend and the tests can use it.
 */

/** A button: the words on it, and the address it goes to */
export type SiteLinkValue = { label: string; url: string }

export const HOME_DEFAULTS = {
  hero: {
    heading: 'For the Glory of God',
    buttons: [
      { label: 'Plan a Visit', url: '/about#services' },
      { label: 'Learn More', url: '/about' },
    ] as SiteLinkValue[],
  },
  // The About page's first sentences, word for word: the church's own wording
  mission:
    'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a ' +
    'congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  whatToExpect: {
    heading: 'What to Expect',
    intro: 'When we gather, we seek to hear from God and respond to him. You can expect:',
    // From the About page's wording
    items: [
      { text: 'Singing together in praise of our Lord' },
      { text: 'Praying together' },
      { text: 'Hearing God’s Word read, preached and taught' },
      { text: 'Expository, Christ-centered preaching' },
    ],
    button: { label: 'What We Believe', url: '/about#beliefs' } as SiteLinkValue,
  },
  community: {
    heading: 'Our Community',
    text: 'Join us! We would love to have you.',
  },
  panels: {
    bulletinHeading: 'This Week’s Bulletin',
    sermonHeading: 'Most Recent Sermon',
    hymnsHeading: 'New Hymns',
  },
}
