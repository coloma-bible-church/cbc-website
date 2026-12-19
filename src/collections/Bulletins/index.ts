import type {
  CollectionAfterChangeHook,
  CollectionAfterDeleteHook,
  CollectionBeforeChangeHook,
  CollectionBeforeOperationHook,
  CollectionConfig,
  DateFieldValidation,
  Field,
  FieldAccess,
  FieldHook,
} from 'payload'

import { revalidateTag } from 'next/cache'
import path from 'path'
import { date } from 'payload/shared'
import { fileURLToPath } from 'url'

import { isAdmin } from '../../access/admins'
import { anyone } from '../../access/anyone'
import { editorsOf, hiddenUnlessReader } from '../../access/byRole'
import { findBulletinFor } from '../../bulletins/find'
import { deletePreview, markPreviewDue, schedulePreview } from '../../bulletins/preview/hooks'
import {
  bulletinFilename,
  bulletinTitle,
  SNAPSHOT_FROM,
  SNAPSHOT_UNTIL,
  sundayDay,
  sundayValue,
  weekdayOf,
} from '../../bulletins/sunday'
import { formatTimeOfDay } from '../../google/events'
import { capPublicReads } from '../../hooks/capPublicReads'
import type { Bulletin } from '../../payload-types'
import { BULLETINS_TAG } from '../../utilities/cacheTags'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/** Where a bulletin's PDF came from */
export const BULLETIN_SOURCES = [
  { label: 'Weekly snapshot', value: 'snapshot' },
  { label: 'Uploaded by an editor', value: 'uploaded' },
  { label: 'Restored from version history', value: 'history' },
] as const

export type BulletinSource = (typeof BULLETIN_SOURCES)[number]['value']

// Whatever the date picker or a script sends, the Sunday is stored as noon in Coloma that day
const storeAsSunday: FieldHook<Bulletin> = ({ value }) =>
  value ? sundayValue(sundayDay(value as Date | string)) : value

// One bulletin per Sunday, and only Sundays. The database's unique index backs this up.
const validateSunday: DateFieldValidation = async (value, options) => {
  const valid = date(value, options)
  if (valid !== true || !value) return valid
  const day = sundayDay(value)
  if (weekdayOf(day) !== 'Sunday') {
    return `Choose a Sunday: ${bulletinTitle(day)} isn’t one.`
  }
  const { id, req } = options
  if (!req?.payload) return true
  const existing = await findBulletinFor(req.payload, day, { req })
  if (existing && String(existing.id) !== String(id)) {
    return (
      `There’s already a bulletin for ${bulletinTitle(day)}. To replace its PDF, open that ` +
      'one from the list of bulletins and upload the new file there.'
    )
  }
  return true
}

// Saves an uploaded PDF as <date>-bulletin.pdf, whatever it was called on the editor's computer
const nameTheFile: CollectionBeforeOperationHook<'bulletins'> = async ({
  args,
  operation,
  req,
}) => {
  if ((operation !== 'create' && operation !== 'update') || !req.file) return args
  const { data, id } = args as { data?: { sunday?: unknown }; id?: number | string }
  let sunday = data?.sunday
  if (!sunday && id !== undefined) {
    const doc = await req.payload
      .findByID({ collection: 'bulletins', id, depth: 0, req })
      .catch(() => undefined)
    sunday = doc?.sunday
  }
  if (typeof sunday === 'string' && sunday) req.file.name = bulletinFilename(sundayDay(sunday))
  return args
}

const deriveFields: CollectionBeforeChangeHook<Bulletin> = ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  const sunday = data.sunday ?? originalDoc?.sunday
  if (sunday) data.title = bulletinTitle(sundayDay(sunday))
  // Only the website itself says a PDF came from the weekly snapshot (through the Local API). A PDF
  // uploaded in the admin, or through the REST API, is an editor's, and so is a snapshot whose file
  // an editor replaced. The one exception: an admin adding a Sunday restored from the Doc's version
  // history (the one-time backfill, docs/OPERATIONS.md) may say so.
  if (req.payloadAPI !== 'local') {
    const restored = operation === 'create' && data.source === 'history' && isAdmin(req.user)
    const newFile = operation === 'create' || Boolean(req.file)
    data.source = restored ? 'history' : newFile ? 'uploaded' : (originalDoc?.source ?? 'uploaded')
  }
  return data
}

// Fields only the website sets, through the Local API; from the admin or the REST API, a value
// sent is ignored
const siteOnly: FieldAccess = () => false

const hidden = { hidden: true, disableBulkEdit: true, disableListColumn: true } as const

/**
 * Where the preview's making is up to, for src/bulletins/preview: whether the PDF still needs one
 * (a new bulletin, or a new file chosen), and after a failed try, how many there have been and
 * when to try again
 */
const PREVIEW_STATE_FIELDS: Field[] = [
  {
    name: 'previewDue',
    type: 'checkbox',
    defaultValue: true,
    access: { create: siteOnly, update: siteOnly },
    admin: hidden,
  },
  {
    name: 'previewTries',
    type: 'number',
    defaultValue: 0,
    access: { create: siteOnly, update: siteOnly },
    admin: hidden,
  },
  {
    name: 'previewRetryAt',
    type: 'date',
    access: { create: siteOnly, update: siteOnly },
    admin: hidden,
  },
]

const revalidateBulletins: CollectionAfterChangeHook<Bulletin> = ({ doc, req: { context } }) => {
  if (!context.disableRevalidate) revalidateTag(BULLETINS_TAG, { expire: 0 })
  return doc
}

const revalidateDeletedBulletin: CollectionAfterDeleteHook<Bulletin> = ({
  doc,
  req: { context },
}) => {
  // Gone at once, not on the next visit but one
  if (!context.disableRevalidate) revalidateTag(BULLETINS_TAG, { expire: 0 })
  return doc
}

/**
 * The weekly bulletin, as a PDF for each Sunday. The live bulletin is a Google Doc the church
 * edits all week, so the website never shows or links it: every Sunday from 10:30 am, Coloma time,
 * the snapshotBulletin job saves it here (src/bulletins/snapshot.ts), and pages show only these.
 */
export const Bulletins: CollectionConfig<'bulletins'> = {
  slug: 'bulletins',
  labels: { singular: 'Bulletin', plural: 'Bulletins' },
  access: {
    create: editorsOf('bulletins'),
    delete: editorsOf('bulletins'),
    read: anyone,
    update: editorsOf('bulletins'),
  },
  defaultSort: '-sunday',
  admin: {
    hidden: hiddenUnlessReader('bulletins'),
    useAsTitle: 'title',
    defaultColumns: ['title', 'source', 'filename', 'updatedAt'],
    listSearchableFields: ['title'],
    description:
      'The bulletin as a PDF for each Sunday, which the website shows. Every Sunday between ' +
      `${formatTimeOfDay(SNAPSHOT_FROM)} and ${formatTimeOfDay(SNAPSHOT_UNTIL)} the website ` +
      'saves the bulletin Google Doc here by itself, so there’s usually nothing to do. If a ' +
      'Sunday is missing or its PDF is wrong, make the PDF in Google Docs (File > Download > PDF ' +
      'Document), then upload it: for a missing Sunday, choose Create New; for a wrong one, open ' +
      'it and choose a new file.',
    components: {
      beforeListTable: ['@/collections/Bulletins/GoogleStatus#GoogleStatus'],
    },
  },
  fields: [
    {
      name: 'sunday',
      label: 'Sunday',
      type: 'date',
      required: true,
      // One bulletin per Sunday; the snapshot looks it up by date
      unique: true,
      index: true,
      validate: validateSunday,
      hooks: { beforeValidate: [storeAsSunday] },
      admin: {
        date: { pickerAppearance: 'dayOnly', displayFormat: 'EEEE, MMMM d, yyyy' },
        description: 'The Sunday this bulletin is for. Pick it on the calendar.',
      },
    },
    {
      // Made from the Sunday by deriveFields
      name: 'title',
      type: 'text',
      admin: {
        readOnly: true,
        position: 'sidebar',
        condition: (data) => Boolean(data?.title),
        description: 'Made from the Sunday’s date',
      },
    },
    {
      name: 'source',
      label: 'Where it came from',
      type: 'select',
      required: true,
      defaultValue: 'uploaded' satisfies BulletinSource,
      options: BULLETIN_SOURCES.map(({ label, value }) => ({ label, value })),
      admin: {
        readOnly: true,
        position: 'sidebar',
        description:
          'Weekly snapshot: saved from the Google Doc on Sunday morning. Uploaded by an editor: ' +
          'someone uploaded the PDF here. Restored from version history: made later from the ' +
          'Doc’s past versions.',
      },
    },
    {
      // Made by the website from the PDF (src/bulletins/preview), never by hand
      name: 'preview',
      label: 'Preview',
      type: 'upload',
      relationTo: 'media',
      access: { create: siteOnly, update: siteOnly },
      admin: {
        readOnly: true,
        position: 'sidebar',
        condition: (data) => Boolean(data?.preview),
        description:
          'A picture of the PDF’s first page, which the website shows with this bulletin. The ' +
          'website makes it by itself a minute or so after a PDF is saved, so there’s nothing to ' +
          'do here. Until it’s ready, the website shows a PDF icon instead.',
      },
    },
    ...PREVIEW_STATE_FIELDS,
  ],
  hooks: {
    beforeOperation: [capPublicReads(), nameTheFile],
    beforeChange: [deriveFields, markPreviewDue],
    afterChange: [revalidateBulletins, schedulePreview],
    afterDelete: [revalidateDeletedBulletin, deletePreview],
  },
  upload: {
    mimeTypes: ['application/pdf'],
    // PDFs: nothing to crop or center on
    crop: false,
    focalPoint: false,
    // Local development without Azure keeps files here; deployed, they're in the media container
    // under bulletins/ (see src/plugins)
    staticDir: path.resolve(dirname, '../../../public/bulletins'),
  },
}
