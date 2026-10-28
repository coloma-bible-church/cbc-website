import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
} from 'payload'

import path from 'path'
import { fileURLToPath } from 'url'

import { authenticated } from '../access/authenticated'
import { capPublicReads } from '../hooks/capPublicReads'
import type { SermonAudio as SermonAudioDoc } from '../payload-types'
import { audioDurationFromUrl } from '../sermons/audioDuration'
import { storedFileURL } from '../sermons/urls'
import { getServerSideURL } from '../utilities/getURL'
import { revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export const AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a']

/**
 * Turns away anything but an MP3 or M4A recording. An edit may leave out the file's name and type;
 * a browser asking to upload a file must give both (`required`).
 */
export function assertAudioFile(
  file: { filename?: unknown; mimeType?: unknown },
  { required = false } = {},
): void {
  const audioName = typeof file.filename === 'string' && /\.(mp3|m4a)$/i.test(file.filename)
  const audioType = typeof file.mimeType === 'string' && AUDIO_TYPES.includes(file.mimeType)
  if (((required || file.filename) && !audioName) || ((required || file.mimeType) && !audioType)) {
    throw new APIError('Upload an MP3 or M4A recording.', 400)
  }
}

// Browser uploads skip Payload's file-content check, and the container is public, so at least
// insist on an audio file name and type
const onlyAudioFiles: CollectionBeforeValidateHook<SermonAudioDoc> = ({ data }) => {
  assertAudioFile(data ?? {})
  return data
}

// Reads the length once a new file is in place. Written straight to the database, so it doesn't
// run the hooks again or count as an edit.
const setDuration: CollectionAfterChangeHook<SermonAudioDoc> = async ({
  doc,
  previousDoc,
  req,
}) => {
  const stored = storedFileURL(doc.url)
  if (!stored || (doc.duration && doc.filename === previousDoc?.filename)) return doc
  const url = stored.startsWith('http') ? stored : `${getServerSideURL()}${stored}`
  const duration = await audioDurationFromUrl(url, doc.mimeType, doc.filesize)
  if (duration) {
    await req.payload.db.updateOne({
      collection: 'sermon-audio',
      id: doc.id,
      data: { duration },
      req,
    })
    return { ...doc, duration }
  }
  req.payload.logger.warn(`Couldn't read the length of ${doc.filename}`)
  return doc
}

export const SermonAudio: CollectionConfig<'sermon-audio'> = {
  slug: 'sermon-audio',
  labels: {
    singular: 'Sermon audio',
    plural: 'Sermon audio',
  },
  access: {
    create: authenticated,
    delete: authenticated,
    // The site's pages, feed and redirect use the Local API and show only published sermons'
    // recordings. Anonymous REST and GraphQL get nothing, so they can't list unpublished ones.
    // Without Azure, Payload's file route serves the files themselves to anyone, as the public
    // container does. With Azure it isn't needed, so it can't serve a recording by its file name.
    read: ({ isReadingStaticFile, req }) =>
      Boolean(req.user) ||
      req.payloadAPI === 'local' ||
      (Boolean(isReadingStaticFile) && !process.env.AZURE_AUDIO_CONNECTION_STRING),
    update: authenticated,
  },
  admin: {
    group: 'Sermons',
    useAsTitle: 'filename',
    defaultColumns: ['filename', 'duration', 'filesize', 'updatedAt'],
  },
  fields: [
    {
      name: 'duration',
      type: 'number',
      admin: {
        readOnly: true,
        description: 'Length in seconds, read from the file after it uploads',
      },
    },
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    beforeValidate: [onlyAudioFiles],
    // A new file gets a new address, so cached pages and the feed must pick it up
    afterChange: [setDuration, revalidateSermonLists],
    afterDelete: [revalidateSermonLists],
  },
  upload: {
    mimeTypes: AUDIO_TYPES,
    // Lets the browser upload straight to Azure (recordings are 30–90 MB, more than the server
    // accepts). Payload still checks the declared type against mimeTypes.
    allowRestrictedFileTypes: true,
    // Local development without Azure keeps files here
    staticDir: path.resolve(dirname, '../../public/sermon-audio'),
  },
}
