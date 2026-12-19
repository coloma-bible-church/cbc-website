// What a list says when it has nothing in it yet: one sentence for each kind of thing, the same on
// every page that lists it (the home page, Resources, the Sermons and Bulletins pages and the
// sermon index pages)

export const EMPTY = {
  /** The home page's sermon panel, /sermons, /sermons/services and a series, speaker or service */
  sermons: 'No sermons yet.',
  /** /sermons/series */
  series: 'No series yet.',
  /** /sermons/speakers */
  speakers: 'No speakers yet.',
  /** The home page's bulletin panel, Resources' bulletins and /bulletins */
  bulletins: 'The newest bulletin will be here after Sunday morning.',
  /** The home page's hymns panel and Resources' hymns */
  hymns: 'New hymns will be listed here.',
} as const
