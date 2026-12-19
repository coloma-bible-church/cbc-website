/**
 * The admin menu's groups, by task. Every collection and global an editor sees names one as its
 * `admin.group`, so the menu has none of Payload's own "Collections" and "Globals".
 *
 * The menu shows the groups in the order their first item comes in the config, and lists a group's
 * collections before its globals (Payload's groupNavItems). So the collections in
 * src/payload.config.ts are in this order, Website's first, and Website's fixed pages come after
 * Pages and Media.
 */
export const MENU_GROUPS = {
  /** The fixed pages, Pages, Menu links, Site settings and Media */
  website: 'Website',
  /** Sermons, Speakers, Series and Sermon audio */
  sermons: 'Sermons',
  /** Bulletins, Hymns, Messages and GroupMe posts */
  office: 'Office',
  /** Users, Activity and Old site records */
  admin: 'Admin',
} as const
