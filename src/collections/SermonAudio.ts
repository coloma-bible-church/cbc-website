import type { CollectionAfterChangeHook, CollectionConfig } from 'payload'

import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '../access/anyone'
import { authenticated } from '../access/authenticated'
import type { SermonAudio as SermonAudioDoc } from '../payload-types'
import { audioDurationFromUrl } from '../sermons/audioDuration'
import { getServerSideURL } from '../utilities/getURL'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

export const AUDIO_TYPES = ['audio/mpeg', 'audio/mp4', 'audio/x-m4a']

// Reads the length once a new file is in place. Written straight to the database, so it doesn't
// run the hooks again or count as an edit.
const setDuration: CollectionAfterChangeHook<SermonAudioDoc> = async ({
  doc,
  previousDoc,
  req,
}) => {
  if (!doc.url || (doc.duration && doc.filename === previousDoc?.filename)) return doc
  const url = doc.url.startsWith('http') ? doc.url : `${getServerSideURL()}${doc.url}`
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
    read: anyone,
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
    afterChange: [setDuration],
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
