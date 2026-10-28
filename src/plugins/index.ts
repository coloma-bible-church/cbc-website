import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { nestedDocsPlugin } from '@payloadcms/plugin-nested-docs'
import { redirectsPlugin } from '@payloadcms/plugin-redirects'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { searchPlugin } from '@payloadcms/plugin-search'
import { azureStorage } from '@payloadcms/storage-azure'
import { Endpoint, Plugin } from 'payload'
import { revalidateRedirects } from '@/hooks/revalidateRedirects'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { searchFields } from '@/search/fieldOverrides'
import { beforeSyncWithSearch } from '@/search/beforeSync'

import { admins } from '@/access/admins'
import { assertAudioFile } from '@/collections/SermonAudio'
import { Page, Post } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'
import { EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME } from '@/utilities/email'

const generateTitle: GenerateTitle<Post | Page> = ({ doc }) => {
  return doc?.title ? `${doc.title} | Payload Website Template` : 'Payload Website Template'
}

const generateURL: GenerateURL<Post | Page> = ({ doc }) => {
  const url = getServerSideURL()

  return doc?.slug ? `${url}/${doc.slug}` : url
}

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

export const plugins: Plugin[] = [
  redirectsPlugin({
    collections: ['pages', 'posts'],
    overrides: {
      // A redirect can send every visitor to another site, so only admins manage them
      access: { create: admins, update: admins, delete: admins },
      // @ts-expect-error - This is a valid override, mapped fields don't resolve to the same type
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'from') {
            return {
              ...field,
              admin: {
                description: 'You will need to rebuild the website when changing this field.',
              },
            }
          }
          return field
        })
      },
      hooks: {
        afterChange: [revalidateRedirects],
      },
    },
  }),
  nestedDocsPlugin({
    collections: ['categories'],
    generateURL: (docs) => docs.reduce((url, doc) => `${url}/${doc.slug}`, ''),
  }),
  seoPlugin({
    generateTitle,
    generateURL,
  }),
  formBuilderPlugin({
    fields: {
      payment: false,
    },
    // Email can only be sent from the website mailbox, so keep the form's "from" as the reply-to address
    beforeEmail: (emails) =>
      emails.map((email) => ({
        ...email,
        from: `${EMAIL_FROM_NAME} <${EMAIL_FROM_ADDRESS}>`,
        replyTo: email.replyTo || email.from,
      })),
    // A form's emails decide who receives visitors' submissions, so only admins manage forms
    formOverrides: {
      access: { create: admins, update: admins, delete: admins },
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if ('name' in field && field.name === 'confirmationMessage') {
            return {
              ...field,
              editor: lexicalEditor({
                features: ({ rootFeatures }) => {
                  return [
                    ...rootFeatures,
                    FixedToolbarFeature(),
                    HeadingFeature({ enabledHeadingSizes: ['h1', 'h2', 'h3', 'h4'] }),
                  ]
                },
              }),
            }
          }
          return field
        })
      },
    },
    formSubmissionOverrides: {
      // Submissions hold visitors' personal details
      access: { read: admins, delete: admins },
    },
  }),
  searchPlugin({
    collections: ['posts'],
    beforeSync: beforeSyncWithSearch,
    searchOverrides: {
      // Search results are generated from posts; only admins edit or delete them by hand
      access: { update: admins, delete: admins },
      fields: ({ defaultFields }) => {
        return [...defaultFields, ...searchFields]
      },
    },
  }),
  // Store uploads in Azure Blob Storage when deployed; local development keeps using public/media
  azureStorage({
    enabled: Boolean(process.env.AZURE_STORAGE_CONNECTION_STRING),
    collections: {
      media: true,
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
  onlyAudioClientUploads,
]
