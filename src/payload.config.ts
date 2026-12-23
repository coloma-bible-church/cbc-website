import { postgresAdapter } from '@payloadcms/db-postgres'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import sharp from 'sharp'
import path from 'path'
import {
  buildConfig,
  PayloadRequest,
  type Access,
  type DocumentTabCondition,
  type SanitizedConfig,
} from 'payload'
import { fileURLToPath } from 'url'

import { Media } from './collections/Media'
import { Pages } from './collections/Pages'
import { Users } from './collections/Users'
import { Sermons } from './collections/Sermons'
import { Speakers } from './collections/Speakers'
import { Series } from './collections/Series'
import { SermonAudio } from './collections/SermonAudio'
import { OldSiteRecords } from './collections/OldSiteRecords'
import { Voiceprints } from './collections/Voiceprints'
import { GroupMePosts } from './collections/GroupMePosts'
import { Bulletins } from './collections/Bulletins'
import { Hymns } from './collections/Hymns'
import { Messages } from './collections/Messages'
import { promoteUsersWithoutRoles } from './collections/Users/hooks/roles'
import { editorsOf, readersOf } from './access/byRole'
import { admins } from './access/admins'
import { hasRole, isAdmin } from './access/roles'
import { Header } from './Header/config'
import { HomePage } from './HomePage/config'
import { AboutPage } from './AboutPage/config'
import { SermonsPage } from './SermonsPage/config'
import { ResourcesPage } from './ResourcesPage/config'
import { ContactPage } from './ContactPage/config'
import { SiteSettings } from './SiteSettings/config'
import { plugins } from './plugins'
import { defaultLexical } from '@/fields/defaultLexical'
import { givePublicIdsToOldRecordings } from './sermons/audioPublicId'
import { cleanUpRecordingTask } from './sermons/sound/task'
import { getServerSideURL } from './utilities/getURL'
import { DEFAULT_OG_IMAGE } from './utilities/mergeOpenGraph'
import { SITE_NAME } from './utilities/siteName'
import { CLOCK_PATTERN } from './utilities/clock'
import { emailAdapter } from './email/adapter'
import { snapshotBulletinTask } from './bulletins/snapshot'
import { bulletinPreviewsTask } from './bulletins/preview/backfill'
import { refreshCalendarTask } from './google/refreshCalendar'
import { tidyEmptyPageDraftsTask } from './collections/Pages/tidyEmptyDrafts'
import { googleStatusEndpoint } from './google/statusEndpoint'
import { contactEndpoint } from './messages/endpoint'
import { migrations } from './migrations'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

let db
const dbUrl = process.env.DATABASE_URL ?? ''
if (/^postgres(ql)?:\/\//.test(dbUrl)) {
  // Only a database on this computer (development, the tests) has its tables changed to match
  // the code as Payload starts. Any other gets its tables only from the migrations in
  // src/migrations, which production runs as it starts: first in the deploy's preflight, against
  // the live database, while the live site still runs the build before. So a migration may only
  // add (a table, a column, an index), never drop or rename what that build still uses; see
  // src/migrations/README.md.
  let host: string
  try {
    host = new URL(dbUrl).hostname
  } catch {
    // Not the URL's own error, which would quote the password
    throw new Error('DATABASE_URL is not a valid URL: is a character in the password not encoded?')
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(host)
  db = postgresAdapter({
    // Enough for a few saves at once, each of which holds a connection for its transaction while
    // Payload reads beside it on another, and leaves room on the server (about 35 connections on
    // a B1ms) for the preflight's copy of the site and backups. A request that
    // still can't get one fails after 30 seconds rather than waiting for good.
    pool: { connectionString: dbUrl, max: 10, connectionTimeoutMillis: 30_000 },
    // Numbered ids, as on SQLite
    idType: 'serial',
    push: local,
    // A mistyped database name mustn't give the site a new, empty database
    disableCreateDatabase: !local,
    migrationDir: path.resolve(dirname, 'migrations'),
    prodMigrations: migrations,
  })
} else if (dbUrl.startsWith('file:')) {
  db = sqliteAdapter({ client: { url: dbUrl } })
} else {
  throw new Error('DATABASE_URL must start with postgres://, postgresql:// or file:')
}

// App Service sets WEBSITE_HOSTNAME to the *.azurewebsites.net host
const appServiceOrigin = process.env.WEBSITE_HOSTNAME
  ? `https://${process.env.WEBSITE_HOSTNAME}`
  : ''

/**
 * When each scheduled job last ran, in the payload-jobs-stats global, which Payload adds as it
 * builds the config (after the plugins) with no access for anyone. Only admins may read or change
 * it through the API; the scheduler reads and writes it straight in the database.
 */
function onlyAdminsSeeJobStats(config: SanitizedConfig): SanitizedConfig {
  const stats = config.globals.find(({ slug }) => slug === 'payload-jobs-stats')
  if (stats) stats.access = { ...stats.access, read: admins, readVersions: admins, update: admins }
  return config
}

/**
 * An item's Edit tab only beside its Versions tab: alone, it would only look like a button that
 * does nothing. The same test as Payload's own for showing Versions.
 */
export const editTabShown: DocumentTabCondition = ({
  collectionConfig,
  globalConfig,
  permissions,
}) =>
  Boolean(
    (collectionConfig?.versions &&
      permissions?.collections?.[collectionConfig.slug]?.readVersions) ||
    (globalConfig?.versions && permissions?.globals?.[globalConfig.slug]?.readVersions),
  )

/**
 * No API tab on any item in the admin, Payload's own included: its raw data means nothing to an
 * editor. Developers still read an item at /api/<collection>/<id> or /api/globals/<slug>. Without
 * it, an item with no versions would have its Edit tab alone, so that goes too (editTabShown).
 */
function hideApiTabs(config: SanitizedConfig): SanitizedConfig {
  for (const entity of [...config.collections, ...config.globals]) {
    // What this changes, alike in a collection's and a global's
    const admin: {
      hideAPIURL?: boolean
      components?: { views?: { edit?: { default?: { tab?: object } } } }
    } = entity.admin
    const edit = admin.components?.views?.edit
    admin.hideAPIURL = true
    admin.components = {
      ...admin.components,
      views: {
        ...admin.components?.views,
        edit: {
          ...edit,
          default: { ...edit?.default, tab: { ...edit?.default?.tab, condition: editTabShown } },
        },
      },
    }
  }
  return config
}

/** Every lock for anyone with a role; an account with none, only its own */
const theirLocks: Access = ({ req: { user } }) =>
  hasRole(user) || (user ? { 'user.value': { equals: user.id } } : false)

/**
 * Who has an item open in the admin, in the payload-locked-documents collection, which Payload
 * also adds as it builds the config with access for any signed-in account. The admin makes each
 * lock straight in the database, in the name of whoever opened the item, and reads, takes over and
 * removes them through the API. Anyone with a role may still do all of that. An account with no
 * role may only read and remove its own (on its account page): it can't add a lock in someone
 * else's name, or take over or remove anyone's.
 */
function onlyRolesLockDocuments(config: SanitizedConfig): SanitizedConfig {
  const locks = config.collections.find(({ slug }) => slug === 'payload-locked-documents')
  if (locks) {
    locks.access = {
      ...locks.access,
      create: ({ req: { user } }) => hasRole(user),
      delete: theirLocks,
      read: theirLocks,
      update: ({ req: { user } }) => hasRole(user),
    }
  }
  return config
}

export default buildConfig({
  admin: {
    // Payload otherwise sends gravatar.com a hash of each signed-in person's email address
    avatar: 'default',
    // A document's Created and Updated, in lists and beside it, with the time as the site writes one
    dateFormat: `MMMM d, yyyy, ${CLOCK_PATTERN}`,
    components: {
      // Finishes a Log out that the server didn't answer
      providers: ['@/components/FinishSignOut#FinishSignOut'],
      // A line above the sign-in form, and a note that whoever sees the form is logged out
      beforeLogin: ['@/components/BeforeLogin', '@/components/FinishSignOut#SignedOut'],
      // Above every page once signed in: on the staging site only, a band saying so
      header: ['@/components/StagingBanner/Admin#AdminStagingBanner'],
      beforeDashboard: [
        // For an account with no role, the only thing on it
        '@/components/NoAccess#NoAccess',
        '@/components/VoiceCheck#VoiceCheck',
        '@/activity/RecentActivity#RecentActivity',
        '@/components/DashboardShortcuts#DashboardShortcuts',
      ],
      // The church's logo and mark wherever the admin would show Payload's
      graphics: {
        Logo: '@/components/AdminBranding#AdminLogo',
        Icon: '@/components/AdminBranding#AdminIcon',
      },
    },
    // The admin's browser tabs, icon and shared-link preview, without Payload's
    meta: {
      titleSuffix: ` – ${SITE_NAME}`,
      description: `Where editors update the ${SITE_NAME} website.`,
      icons: [
        { rel: 'icon', type: 'image/svg+xml', url: '/favicon.svg' },
        { rel: 'icon', sizes: '32x32', url: '/favicon.ico' },
        { rel: 'apple-touch-icon', url: '/apple-touch-icon.png' },
      ],
      openGraph: {
        siteName: SITE_NAME,
        title: SITE_NAME,
        description: `Where editors update the ${SITE_NAME} website.`,
        images: [{ url: `${getServerSideURL()}${DEFAULT_OG_IMAGE}`, width: 1200, height: 630 }],
      },
      robots: 'noindex, nofollow',
      // Payload would draw each admin page's shared-link picture with its own logo
      defaultOGImageType: 'off',
    },
    importMap: {
      baseDir: path.resolve(dirname),
    },
    user: Users.slug,
    livePreview: {
      breakpoints: [
        {
          label: 'Mobile',
          name: 'mobile',
          width: 375,
          height: 667,
        },
        {
          label: 'Tablet',
          name: 'tablet',
          width: 768,
          height: 1024,
        },
        {
          label: 'Desktop',
          name: 'desktop',
          width: 1440,
          height: 900,
        },
      ],
    },
  },
  // This config helps us configure global or default features that the other editors can inherit
  editor: defaultLexical,
  folders: {
    // Media is the only collection with folders, and its list has its own Folders tab, so the
    // menu's Browse by Folder link, which Payload shows to everyone, roles or none, is left out
    browseByFolder: false,
    // Media's folders, which Pages arranges and those who add photos pick from
    // (src/access/roles.ts). Payload's own rules would let any signed-in account change them.
    collectionOverrides: [
      ({ collection }) => ({
        ...collection,
        access: {
          create: editorsOf('payload-folders'),
          delete: editorsOf('payload-folders'),
          read: readersOf('payload-folders'),
          readVersions: readersOf('payload-folders'),
          update: editorsOf('payload-folders'),
        },
      }),
    ],
  },
  db: db,
  // In the admin menu's order (src/utilities/adminMenu.ts): Website, Sermons, Office, then Admin,
  // where the activity log goes after Users
  collections: [
    Pages,
    Media,
    Sermons,
    Speakers,
    Series,
    SermonAudio,
    Bulletins,
    Hymns,
    Messages,
    GroupMePosts,
    Users,
    OldSiteRecords,
    // Not in the menu
    Voiceprints,
  ],
  cors: [getServerSideURL()].filter(Boolean),
  // Cookie-authenticated requests are only accepted from these origins
  csrf: [getServerSideURL(), appServiceOrigin].filter(Boolean),
  // GET /api/google-status, for editors (src/google/statusEndpoint.ts), and POST /api/contact, the
  // Contact page's message form (src/messages/endpoint.ts)
  endpoints: [googleStatusEndpoint, contactEndpoint],
  // On App Service, send through Microsoft 365 with the managed identity; on the staging site,
  // only password resets (src/email/adapter.ts). Elsewhere (local development), Payload logs each
  // email's address and subject.
  email: emailAdapter(),
  // The site and the admin use the REST and Local APIs; GraphQL is unused
  graphQL: {
    disable: true,
  },
  globals: [HomePage, AboutPage, SermonsPage, ResourcesPage, ContactPage, Header, SiteSettings],
  i18n: {
    translations: {
      en: {
        fields: {
          // Over the list of sections to add to a page, whose button says "Add Section"
          searchForBlock: 'Search for a section',
        },
        version: {
          // All the admin's Restore button says when a restore fails. A fixed page's draft can't
          // be restored over the published page (refuseDraftRestore in
          // src/utilities/pageGlobal.ts). A sermon restored as a draft isn't checked for
          // duplicates until it's published, and publishing says what's wrong.
          problemRestoringVersion:
            'There was a problem restoring this version. A draft of a page can’t be restored over ' +
            'the published page: restore one marked Previously Published. If it’s a sermon, it ' +
            'may be a duplicate: choose Restore as draft instead, then publish it to see why.',
          // Confirming a restore of a fixed page (the only globals with versions)
          aboutToRestoreGlobal:
            'You’re about to put the {{label}} back as it was on {{versionDate}}.',
        },
      },
    },
  },
  // Each logs a failure rather than stopping the site from starting, and tries again next start
  onInit: async (payload) => {
    await promoteUsersWithoutRoles(payload)
    await givePublicIdsToOldRecordings(payload)
  },
  plugins,
  secret: process.env.PAYLOAD_SECRET,
  sharp,
  // Payload otherwise sends usage statistics to its makers each time the site starts
  telemetry: false,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  jobs: {
    access: {
      // /api/payload-jobs/run and /handle-schedules: for the Logic App, with the cron secret, and
      // for admins signed in. Scheduled publishing queues its jobs with each item's own access.
      run: ({ req }: { req: PayloadRequest }): boolean => {
        if (isAdmin(req.user)) return true

        const secret = process.env.CRON_SECRET
        if (!secret) return false

        const authHeader = req.headers.get('authorization')
        return authHeader === `Bearer ${secret}`
      },
    },
    // Scheduled publishing adds its own task. The snapshot's, the previews', the calendar refresh's
    // and the recordings' clean-up's schedules make each call to /api/payload-jobs/run (every 5
    // minutes, from the Logic App) queue them; see src/bulletins/snapshot.ts,
    // src/bulletins/preview/backfill.ts, src/google/refreshCalendar.ts and src/sermons/sound/task.ts.
    // The Pages tidy runs daily (src/collections/Pages/tidyEmptyDrafts.ts).
    tasks: [
      snapshotBulletinTask,
      bulletinPreviewsTask,
      refreshCalendarTask,
      cleanUpRecordingTask,
      tidyEmptyPageDraftsTask,
    ],
  },
})
  .then(onlyAdminsSeeJobStats)
  .then(onlyRolesLockDocuments)
  .then(hideApiTabs)
