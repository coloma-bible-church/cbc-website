import {
  APIError,
  type CollectionAfterChangeHook,
  type CollectionBeforeDeleteHook,
  type CollectionBeforeValidateHook,
  type CollectionConfig,
} from 'payload'

import path from 'path'
import { fileURLToPath } from 'url'

import { editorsOf, hiddenUnlessReader } from '../access/byRole'
import { canRead } from '../access/roles'
import { capPublicReads } from '../hooks/capPublicReads'
import type { SermonAudio as SermonAudioDoc } from '../payload-types'
import { audioDurationFromUrl } from '../sermons/audioDuration'
import { recordingPublicId } from '../sermons/audioPublicId'
import { findDuplicateRecording } from '../sermons/duplicates'
import { storedFileURL } from '../sermons/urls'
import { forgetVoiceprints } from '../sermons/voice/recordings'
import { MENU_GROUPS } from '../utilities/adminMenu'
import { getServerSideURL } from '../utilities/getURL'
import { keepWhatSermonsUse } from './Sermons/hooks/keepWhatSermonsUse'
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

// Reads the length once a new file is in place, and notes a recording it may duplicate: one of
// about the same length and size uploaded lately. Written straight to the database, so it doesn't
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
    const possibleDuplicateOf =
      (await findDuplicateRecording(req, { id: doc.id, duration, filesize: doc.filesize })) ?? null
    // A new file is a new match, so an editor's earlier Not a duplicate no longer applies
    const found = { duration, possibleDuplicateOf, notADuplicate: false }
    await req.payload.db.updateOne({ collection: 'sermon-audio', id: doc.id, data: found, req })
    return { ...doc, ...found }
  }
  req.payload.logger.warn(`Couldn't read the length of ${doc.filename}`)
  return doc
}

// A recording's voiceprints describe its file, so they go with it, and when it's replaced; so does
// an editor's word about whose voice it is
const forgetVoices: CollectionAfterChangeHook<SermonAudioDoc> = async ({
  doc,
  previousDoc,
  req,
}) => {
  if (previousDoc?.filename && doc.filename !== previousDoc.filename) {
    await forgetVoiceprints(req.payload, doc.id)
    if (doc.speakerConfirmed?.speaker) {
      const cleared = () => ({ speakerConfirmed: { speaker: null, by: null, at: null } })
      await req.payload.db.updateOne({
        collection: 'sermon-audio',
        id: doc.id,
        data: cleared(),
        req,
      })
      return { ...doc, ...cleared() }
    }
  }
  return doc
}
// Before the recording goes: on SQLite its voiceprints' required link to it would block the delete.
// After the in-use check, so a delete it turns away keeps them.
const forgetVoicesOfDeleted: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await forgetVoiceprints(req.payload, id)
}

// Deleting the extra copy is how editors settle a duplicate upload. MongoDB would keep pointing at
// it (SQLite clears the reference itself). One update, on the indexed possibleDuplicateOf.
const forgetTwin: CollectionBeforeDeleteHook = async ({ id, req }) => {
  await req.payload.db.updateMany({
    collection: 'sermon-audio',
    where: { possibleDuplicateOf: { equals: id } },
    data: { possibleDuplicateOf: null, notADuplicate: false },
    returning: false,
    req,
  })
}

export const SermonAudio: CollectionConfig<'sermon-audio'> = {
  slug: 'sermon-audio',
  labels: {
    singular: 'Sermon audio',
    plural: 'Sermon audio',
  },
  access: {
    create: editorsOf('sermon-audio'),
    delete: editorsOf('sermon-audio'),
    // The site's pages, feed and redirect use the Local API and show only published sermons'
    // recordings. Other REST and GraphQL requests get nothing, unless their account's roles read
    // recordings, so they can't list unpublished ones. Without Azure, Payload's file route serves
    // the files themselves to anyone, as the public container does. With Azure it isn't needed, so
    // it can't serve a recording by its file name.
    read: ({ isReadingStaticFile, req }) =>
      canRead(req.user, 'sermon-audio') ||
      req.payloadAPI === 'local' ||
      (Boolean(isReadingStaticFile) && !process.env.AZURE_AUDIO_CONNECTION_STRING),
    update: editorsOf('sermon-audio'),
  },
  admin: {
    hidden: hiddenUnlessReader('sermon-audio'),
    group: MENU_GROUPS.sermons,
    useAsTitle: 'filename',
    defaultColumns: ['filename', 'duration', 'filesize', 'updatedAt'],
  },
  fields: [
    {
      name: 'sermonsUsingIt',
      type: 'ui',
      admin: {
        position: 'sidebar',
        disableListColumn: true,
        components: { Field: '@/collections/SermonsUsingRecording#SermonsUsingRecording' },
      },
    },
    {
      name: 'duration',
      type: 'number',
      // Finding a recording uploaded twice compares lengths
      index: true,
      admin: {
        readOnly: true,
        description: 'Length in seconds, read from the file after it uploads',
        // The list shows it as the site's player does: 45:10, 1:02:05
        components: { Cell: '@/components/DurationCell#DurationCell' },
      },
    },
    {
      name: 'possibleDuplicateOf',
      label: 'Possible duplicate of',
      type: 'relationship',
      relationTo: 'sermon-audio',
      // The sermon editor looks up recordings that may duplicate its own
      index: true,
      // Never filled in when read: only its id is needed
      maxDepth: 0,
      admin: {
        readOnly: true,
        position: 'sidebar',
        condition: (data) => Boolean(data?.possibleDuplicateOf),
        description:
          'Another recording uploaded within a week of this one, of almost the same length and ' +
          'size: maybe the same sermon uploaded twice. If so, keep one, and delete the other once ' +
          'no sermon uses it. If not, tick Not a duplicate.',
      },
    },
    {
      // Sermons of about the same length are common, so editors can dismiss a wrong match
      name: 'notADuplicate',
      label: 'Not a duplicate',
      type: 'checkbox',
      admin: {
        position: 'sidebar',
        condition: (data) => Boolean(data?.possibleDuplicateOf),
        description: 'The two are different sermons, so their sermons’ notes leave this out',
      },
    },
    {
      // An editor's word that the recording is by this speaker although it sounds like someone
      // else, so the speaker check stops doubting it. Only for that speaker: choosing another lets
      // the check speak up again. Set and taken back from the speaker check and the note under a
      // sermon's speaker.
      name: 'speakerConfirmed',
      label: 'Speaker confirmed',
      type: 'group',
      // Written only by the voice-confirm endpoint and the hooks that take it back (straight to
      // the database), so a recording's form opened before a change can't save an old value
      access: { create: () => false, update: () => false },
      admin: {
        position: 'sidebar',
        condition: (data) => Boolean(data?.speakerConfirmed?.speaker),
        description:
          'An editor confirmed who preached, although the recording sounds like someone else. ' +
          'Undo it from the note under a sermon’s speaker.',
      },
      fields: [
        {
          name: 'speaker',
          type: 'relationship',
          relationTo: 'speakers',
          maxDepth: 0,
          admin: { readOnly: true },
        },
        {
          name: 'by',
          type: 'relationship',
          relationTo: 'users',
          maxDepth: 0,
          admin: { readOnly: true },
        },
        { name: 'at', type: 'date', admin: { readOnly: true } },
      ],
    },
    {
      name: 'legacyId',
      type: 'number',
      label: 'Id on the old site',
      index: true,
      // A copy is a new recording, not the old site's
      hooks: { beforeDuplicate: [() => null] },
      admin: {
        readOnly: true,
        position: 'sidebar',
        // Only imported recordings have one
        condition: (data) => data?.legacyId != null,
        description:
          'The file’s id in the old Church Plant Media site, which it was imported from.',
      },
    },
    {
      // What the recording's address on the site and in the podcast feed is made from
      // (recordingPublicId), stored so it outlives the recording's id, which moving to another
      // database changes
      name: 'publicId',
      type: 'text',
      // The address is looked up by it
      index: true,
      // Recordings without one yet don't clash: SQL's unique indexes leave out nulls
      unique: true,
      admin: { readOnly: true, hidden: true },
      hooks: {
        // A copy is a new recording, and gets one of its own as it's created
        beforeDuplicate: [() => null],
        beforeChange: [recordingPublicId],
      },
    },
    {
      name: 'oldSiteRecord',
      type: 'ui',
      admin: {
        position: 'sidebar',
        disableListColumn: true,
        components: {
          Field: {
            path: '@/collections/OldSiteRecordLink#OldSiteRecordLink',
            clientProps: { kind: 'file' },
          },
        },
      },
    },
  ],
  hooks: {
    beforeOperation: [capPublicReads()],
    beforeValidate: [onlyAudioFiles],
    // A new file gets a new address, so cached pages and the feed must pick it up
    afterChange: [setDuration, forgetVoices, revalidateSermonLists],
    beforeDelete: [keepWhatSermonsUse('audio', 'recording'), forgetTwin, forgetVoicesOfDeleted],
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
