import { compatibilityOptions, mongooseAdapter } from '@payloadcms/db-mongodb'
import { sqliteAdapter } from '@payloadcms/db-sqlite'
import sharp from 'sharp'
import path from 'path'
import { buildConfig, getQueryDraftsSort, PayloadRequest } from 'payload'
import { fileURLToPath } from 'url'

import { Categories } from './collections/Categories'
import { Media } from './collections/Media'
import { Pages } from './collections/Pages'
import { Posts } from './collections/Posts'
import { Users } from './collections/Users'
import { Sermons } from './collections/Sermons'
import { Speakers } from './collections/Speakers'
import { Series } from './collections/Series'
import { SermonAudio } from './collections/SermonAudio'
import { OldSiteRecords } from './collections/OldSiteRecords'
import { Voiceprints } from './collections/Voiceprints'
import { Bulletins } from './collections/Bulletins'
import { GroupMePosts } from './collections/GroupMePosts'
import { promoteUsersWithoutRoles } from './collections/Users/hooks/roles'
import { Footer } from './Footer/config'
import { Header } from './Header/config'
import { plugins } from './plugins'
import { defaultLexical } from '@/fields/defaultLexical'
import { getServerSideURL } from './utilities/getURL'
import { EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME, EMAIL_REPLY_TO } from './utilities/email'
import { microsoftGraphAdapter } from './email/microsoftGraphAdapter'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

let db
const dbUrl = process.env.DATABASE_URL ?? ''
const isCosmosDb = dbUrl.includes('.mongo.cosmos.azure.com')
if (/^mongodb(\+srv)?:\/\//.test(dbUrl)) {
  db = mongooseAdapter({
    url: dbUrl,
    // Cosmos DB for MongoDB (RU) has no multi-collection transactions or $lookup pipelines,
    // rejects multi-field sorts, and only builds unique indexes on empty collections
    ...(isCosmosDb
      ? { ...compatibilityOptions.cosmosdb, disableFallbackSort: true, ensureIndexes: true }
      : {}),
    afterCreateConnection: (adapter) => {
      const queryDrafts = adapter.queryDrafts.bind(adapter)
      adapter.queryDrafts = (args) => {
        if (args.sort) {
          return queryDrafts(args)
        } else {
          return queryDrafts({
            ...args,
            sort: getQueryDraftsSort({
              collectionConfig: adapter.payload.collections[args.collection].config,
            }),
          })
        }
      }
    },
  })
} else if (dbUrl.startsWith('file:')) {
  db = sqliteAdapter({ client: { url: dbUrl } })
} else {
  throw new Error('DATABASE_URL must start with mongodb://, mongodb+srv:// or file:')
}

// App Service sets WEBSITE_HOSTNAME to the *.azurewebsites.net host
const appServiceOrigin = process.env.WEBSITE_HOSTNAME
  ? `https://${process.env.WEBSITE_HOSTNAME}`
  : ''

export default buildConfig({
  admin: {
    components: {
      // The `BeforeLogin` component renders a message that you see while logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below.
      beforeLogin: ['@/components/BeforeLogin'],
      // The `BeforeDashboard` component renders the 'welcome' block that you see after logging into your admin panel.
      // Feel free to delete this at any time. Simply remove the line below.
      beforeDashboard: [
        '@/components/VoiceCheck#VoiceCheck',
        '@/activity/RecentActivity#RecentActivity',
        '@/components/BeforeDashboard',
      ],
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
  db: db,
  // Cosmos DB can only sort on indexed fields
  indexSortableFields: isCosmosDb,
  collections: [
    Pages,
    Posts,
    Media,
    Categories,
    Users,
    Sermons,
    Speakers,
    Series,
    SermonAudio,
    OldSiteRecords,
    Voiceprints,
    Bulletins,
    GroupMePosts,
  ],
  cors: [getServerSideURL()].filter(Boolean),
  // Cookie-authenticated requests are only accepted from these origins
  csrf: [getServerSideURL(), appServiceOrigin].filter(Boolean),
  // On App Service, send through Microsoft 365 with the managed identity. Elsewhere (local
  // development), Payload writes emails, including password-reset links, to the log.
  email: process.env.IDENTITY_ENDPOINT
    ? microsoftGraphAdapter({
        defaultFromAddress: EMAIL_FROM_ADDRESS,
        defaultFromName: EMAIL_FROM_NAME,
        defaultReplyTo: EMAIL_REPLY_TO,
      })
    : undefined,
  // The site and the admin use the REST and Local APIs; GraphQL is unused
  graphQL: {
    disable: true,
  },
  globals: [Header, Footer],
  i18n: {
    translations: {
      en: {
        version: {
          // All the admin's Restore button says when a restore fails. A sermon restored as a draft
          // isn't checked for duplicates until it's published, and publishing says what's wrong.
          problemRestoringVersion:
            'There was a problem restoring this version. If it’s a sermon, it may be a duplicate: ' +
            'choose Restore as draft instead, then publish it to see why.',
        },
      },
    },
  },
  onInit: promoteUsersWithoutRoles,
  plugins,
  secret: process.env.PAYLOAD_SECRET,
  sharp,
  typescript: {
    outputFile: path.resolve(dirname, 'payload-types.ts'),
  },
  jobs: {
    access: {
      run: ({ req }: { req: PayloadRequest }): boolean => {
        // Allow logged in users to execute this endpoint (default)
        if (req.user) return true

        const secret = process.env.CRON_SECRET
        if (!secret) return false

        // If there is no logged in user, then check
        // for the Vercel Cron secret to be present as an
        // Authorization header:
        const authHeader = req.headers.get('authorization')
        return authHeader === `Bearer ${secret}`
      },
    },
    tasks: [],
  },
})
