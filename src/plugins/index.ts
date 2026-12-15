import { formBuilderPlugin } from '@payloadcms/plugin-form-builder'
import { nestedDocsPlugin } from '@payloadcms/plugin-nested-docs'
import { redirectsPlugin } from '@payloadcms/plugin-redirects'
import { seoPlugin } from '@payloadcms/plugin-seo'
import { searchPlugin } from '@payloadcms/plugin-search'
import { azureStorage } from '@payloadcms/storage-azure'
import {
  APIError,
  type CollectionBeforeValidateHook,
  Endpoint,
  type Field,
  Plugin,
  type TextField,
  type TextFieldSingleValidation,
} from 'payload'
import { text } from 'payload/shared'
import { capPublicReads } from '@/hooks/capPublicReads'
import { revalidateRedirects } from '@/hooks/revalidateRedirects'
import { GenerateTitle, GenerateURL } from '@payloadcms/plugin-seo/types'
import { FixedToolbarFeature, HeadingFeature, lexicalEditor } from '@payloadcms/richtext-lexical'
import { searchFields } from '@/search/fieldOverrides'
import { beforeSyncWithSearch } from '@/search/beforeSync'

import { admins } from '@/access/admins'
import { activityLog } from '@/activity/plugin'
import { keepUploadsApart } from '@/plugins/uploads'
import { assertAudioFile } from '@/collections/SermonAudio'
import { MAX_RECIPIENTS, toRecipients } from '@/email/microsoftGraphAdapter'
import { Page, Post } from '@/payload-types'
import { getServerSideURL } from '@/utilities/getURL'
import { EMAIL_FROM_ADDRESS, EMAIL_FROM_NAME } from '@/utilities/email'

// The SEO tab's suggested title; the page adds "| Coloma Bible Church" itself (see generateMeta)
const generateTitle: GenerateTitle<Post | Page> = ({ doc }) => doc?.title || ''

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

/**
 * The form builder fills a form email's {{field}} placeholders in with the visitor's answers. In
 * To, CC or BCC that would let anyone send the church's email wherever they like, so those hold
 * fixed addresses only (the reply-to can still be the visitor's).
 */
export const fixedRecipients: TextFieldSingleValidation = (value, options) => {
  if (value?.includes('{{')) {
    return "Recipients can't come from the form's answers. Enter fixed email addresses."
  }
  const { emailTo, cc, bcc } = (options.siblingData ?? {}) as Record<string, string | undefined>
  const addresses = [emailTo, cc, bcc].filter((list): list is string => Boolean(list))
  if (value && toRecipients(addresses).length > MAX_RECIPIENTS) {
    return `An email can go to at most ${MAX_RECIPIENTS} addresses across To, CC and BCC.`
  }
  return text(value, options)
}

const RECIPIENT_FIELDS = ['emailTo', 'cc', 'bcc']

const withFixedRecipients = (fields: Field[]): Field[] =>
  fields.map((field) => {
    if (field.type === 'row') return { ...field, fields: withFixedRecipients(field.fields) }
    if (field.type === 'text' && !field.hasMany && RECIPIENT_FIELDS.includes(field.name)) {
      return { ...field, validate: fixedRecipients }
    }
    return field
  })

// Far more than any of the church's forms needs, but a submission can't store megabytes
const MAX_ANSWERS = 50
const MAX_ANSWER_LENGTH = 10_000
const MAX_FIELD_NAME_LENGTH = 100

const size = (value: unknown) =>
  typeof value === 'string' ? value.length : (JSON.stringify(value) ?? '').length

/** Anyone can submit a form, so turn away submissions with too many or too long answers */
export const limitSubmissionSize: CollectionBeforeValidateHook = ({ data }) => {
  const answers: unknown = data?.submissionData
  if (!Array.isArray(answers)) return data
  if (answers.length > MAX_ANSWERS) {
    throw new APIError(`A form can send at most ${MAX_ANSWERS} answers.`, 400)
  }
  for (const answer of answers) {
    const { field, value } = (answer ?? {}) as { field?: unknown; value?: unknown }
    if (size(field) > MAX_FIELD_NAME_LENGTH) {
      throw new APIError(`A field name can be at most ${MAX_FIELD_NAME_LENGTH} characters.`, 400)
    }
    if (size(value) > MAX_ANSWER_LENGTH) {
      throw new APIError(`An answer can be at most ${MAX_ANSWER_LENGTH} characters.`, 400)
    }
  }
  return data
}

/** What the site's search finds, besides sermons (which it searches itself) */
export const SEARCH_COLLECTIONS = ['posts']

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
        beforeOperation: [capPublicReads()],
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
      hooks: {
        beforeOperation: [capPublicReads()],
      },
      fields: ({ defaultFields }) => {
        return defaultFields.map((field) => {
          if (field.type === 'array' && field.name === 'emails') {
            return { ...field, fields: withFixedRecipients(field.fields) }
          }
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
      hooks: {
        beforeValidate: [limitSubmissionSize],
      },
    },
  }),
  searchPlugin({
    collections: SEARCH_COLLECTIONS,
    beforeSync: beforeSyncWithSearch,
    searchOverrides: {
      // Search results are generated from posts; only admins edit or delete them by hand
      access: { update: admins, delete: admins },
      hooks: {
        beforeOperation: [capPublicReads()],
      },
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
      // The weekly bulletins' PDFs, in the same private container, which the site serves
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
  // Last, so it can record changes to the collections the plugins above add
  activityLog(),
]
