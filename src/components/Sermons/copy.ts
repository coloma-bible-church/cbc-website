/**
 * The words on the Sermons page, in one place so they're easy to find and change. (The lists'
 * own text, like "Next" and "Page 1 of 48", lives with the lists.)
 */
export const SERMONS_COPY = {
  heroHeading: 'Listen Now',
  // Read before the hero's heading by screen readers only, so the page's h1 names the page
  // ("Sermons: Listen Now") while it looks just as designed
  heroHeadingHidden: 'Sermons: ',
  latestHeading: 'Latest Sermon',
  // The design's sentence went on ("Our messages consist of…"); the church may add to it
  latestIntro: 'Listen to our latest sermon here.',
  archiveHeading: 'Sermon Archive',
} as const
