import { azureStorage } from '@payloadcms/storage-azure'
import { Endpoint, Plugin, type TextField } from 'payload'

import { activityLog } from '@/activity/plugin'
import { keepUploadsApart } from '@/plugins/uploads'
import { assertAudioFile } from '@/collections/SermonAudio'

// Without a trailing slash: the storage plugin adds its own before the container's name
const accountURL = (url?: string) => (url || '').replace(/\/+$/, '')

// Where @payloadcms/storage-azure signs a browser's upload ("-1", "-2"… when several plugins do)
const SIGNED_UPLOAD_PATH = '/storage-azure-generate-signed-url'

/**
 * The browser puts a recording in the public container before Payload sees the new document, so a
 * file the collection then turns down would stay there, and in the backups. This refuses to sign
 * an upload of anything but an MP3 or M4A recording; other collections' uploads pass straight on.
 */
export const onlyAudioClientUploads: Plugin = (config) => ({
  ...config,
  endpoints: config.endpoints?.map((endpoint): Endpoint =>
    endpoint.path.startsWith(SIGNED_UPLOAD_PATH)
      ? {
          ...endpoint,
          handler: async (req) => {
            if (req.json) {
              const body = await req.json()
              if (body?.collectionSlug === 'sermon-audio') {
                assertAudioFile(body, { required: true })
              }
              // The plugin's handler reads the body too, and a request's body can be read once
              req.json = async () => body
            }
            return endpoint.handler(req)
          },
        }
      : endpoint,
  ),
})

// Where in its storage account each upload's file is: `prefix`, and `_objectKey`, the folder of its
// own that a browser upload gets (a recording's address is <prefix>/<_objectKey>/<filename>)
const STORAGE_FIELDS: TextField[] = ['prefix', '_objectKey'].map((name) => ({
  name,
  type: 'text',
  admin: {
    disableBulkEdit: true,
    disableGroupBy: true,
    disableListColumn: true,
    disableListFilter: true,
    hidden: true,
    readOnly: true,
  },
}))

// The folder in its container that a collection's files go in, where it isn't the top
const STORAGE_PREFIXES: Record<string, string> = { bulletins: 'bulletins' }

/**
 * The storage plugins add these fields only when they're switched on, which is only on Azure. On
 * PostgreSQL every field is a column, made only by the migrations in src/migrations, so the fields
 * are here whether or not the plugins are on: a migration made on a developer's computer then has
 * the columns production writes. A field the plugin added already is left as it is. Where a
 * collection's files go in a folder (`prefixes`), the plugin makes that the prefix column's
 * default, so this does too: otherwise the column would differ with the plugin on and off.
 */
export const keepStorageFields =
  (slugs: string[], prefixes: Record<string, string> = {}): Plugin =>
  (config) => ({
    ...config,
    collections: config.collections?.map((collection) => {
      if (!slugs.includes(collection.slug)) return collection
      const prefix = prefixes[collection.slug]
      const missing = STORAGE_FIELDS.filter(
        (field) =>
          !collection.fields.some((existing) => 'name' in existing && existing.name === field.name),
      ).map((field) =>
        field.name === 'prefix' && prefix ? { ...field, defaultValue: prefix } : field,
      )
      return { ...collection, fields: [...collection.fields, ...missing] }
    }),
  })

export const plugins: Plugin[] = [
  // Store uploads in Azure Blob Storage when deployed; local development keeps using public/media
  azureStorage({
    enabled: Boolean(process.env.AZURE_STORAGE_CONNECTION_STRING),
    collections: {
      media: true,
      // The weekly bulletins' PDFs, in the same container, under bulletins/. Anyone who has a
      // file's exact address can read it, though nobody can list them (main.bicep), so nothing
      // private may go in Media or Bulletins. The site serves the PDFs at /bulletins/<date>.pdf.
      bulletins: { prefix: STORAGE_PREFIXES.bulletins },
    },
    connectionString: process.env.AZURE_STORAGE_CONNECTION_STRING || '',
    containerName: process.env.AZURE_STORAGE_CONTAINER_NAME || 'media',
    baseURL: accountURL(process.env.AZURE_STORAGE_ACCOUNT_BASEURL),
    allowContainerCreate: false,
  }),
  // Sermon recordings live in a public container, so players and podcast apps download them
  // straight from Azure. The browser uploads them directly: they're bigger than the server accepts.
  azureStorage({
    enabled: Boolean(process.env.AZURE_AUDIO_CONNECTION_STRING),
    collections: {
      'sermon-audio': { disablePayloadAccessControl: true },
    },
    connectionString: process.env.AZURE_AUDIO_CONNECTION_STRING || '',
    containerName: process.env.AZURE_AUDIO_CONTAINER_NAME || 'sermons',
    baseURL: accountURL(process.env.AZURE_AUDIO_ACCOUNT_BASEURL),
    allowContainerCreate: false,
    clientUploads: true,
  }),
  keepStorageFields(['media', 'sermon-audio', 'bulletins'], STORAGE_PREFIXES),
  // After the storage plugins, whose hooks keep a save's file where another save can find it
  keepUploadsApart(['media', 'sermon-audio', 'bulletins']),
  onlyAudioClientUploads,
  // Last, so it sees the collections as the plugins above leave them
  activityLog(),
]
