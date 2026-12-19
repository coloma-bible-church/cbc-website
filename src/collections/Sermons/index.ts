import type {
  CollectionBeforeValidateHook,
  CollectionConfig,
  NumberField,
  NumberFieldSingleValidation,
} from 'payload'

import { slugField } from 'payload'
import { number } from 'payload/shared'

import { editorsOf, hiddenUnlessReader, publishedOrReadersOf, readersOf } from '../../access/byRole'
import { runningJob, SCHEDULED_PUBLISHING } from '../../activity/record'
import { addressSlug } from '../../fields/addressSlug'
import { FUTURE_SERMON_WARNING, futureDateWarning } from '../../fields/warnings'
import type { Sermon } from '../../payload-types'
import { BOOKS, validatePassage, type Passage, type PassageNumber } from '../../sermons/bible'
import { newEpisodeGuid } from '../../sermons/podcast'
import { SERVICES, sermonSlug } from '../../sermons/services'
import { sermonPath } from '../../sermons/urls'
import { capPublicReads } from '../../hooks/capPublicReads'
import { MENU_GROUPS } from '../../utilities/adminMenu'
import { noteLiveState } from '../../utilities/draftSaves'
import { generatePreviewPath } from '../../utilities/generatePreviewPath'
import { possibleDuplicatesEndpoint } from './endpoints/possibleDuplicates'
import { voiceCheckEndpoint, voiceConfirmEndpoint, voiceMatchesEndpoint } from './endpoints/voice'
import { deriveSermonFields } from './hooks/deriveSermonFields'
import { forgetSpeakerConfirmation } from './hooks/forgetSpeakerConfirmation'
import { noteRestoreAsDraft, preventDuplicates } from './hooks/preventDuplicates'
import { revalidateSermon, revalidateSermonDelete } from './hooks/revalidateSermon'
import { sermonTime } from './hooks/sermonTime'

// Filled in by deriveSermonFields; kept out of the editor but still queryable
const derived = { readOnly: true, hidden: true } as const

/**
 * A chapter or verse of a passage, checked against its book and the passage's other numbers as the
 * sermon is published (drafts aren't checked), with the message under the number to fix: the
 * fields are too narrow for Payload's own error tooltip. Scheduled publishing skips that check:
 * nobody is there to see its message, and a sermon that silently stayed a draft would be worse
 * than one published with a passage to correct.
 */
const passageNumber = (name: PassageNumber, label: string, max: number): NumberField => {
  const validate: NumberFieldSingleValidation = (value, options) => {
    const problem =
      runningJob() === SCHEDULED_PUBLISHING
        ? undefined
        : validatePassage(options.siblingData as Partial<Passage>)[name]
    return problem ?? number(value, options)
  }
  return {
    name,
    label,
    type: 'number',
    min: 1,
    max,
    validate,
    admin: {
      width: '15%',
      components: {
        Description: '@/fields/ErrorBelow#ErrorBelow',
        Error: '@/fields/ErrorBelow#NoErrorTooltip',
      },
    },
  }
}

// The longest a slug gets: sermonSlug's date, a hyphen and at most 80 characters of title
const SLUG_LENGTH = 91

/**
 * The sermon's address, whenever the site makes it: from the date and title, or, when another
 * sermon has that one, drafts included, with the service added ("…-evening"), then a number. So
 * a morning and an evening sermon with the same date and title get an address each by themselves.
 * The slug field's own hook makes it as a sermon is created, and on a later save only while
 * generation is on (generateSlug, which creating it switches off), but only after the required
 * check, so it's made here too. An address with something added switches generation off, so that
 * hook keeps it rather than making the plain one again.
 */
export const sermonAddress: CollectionBeforeValidateHook<Sermon> = async ({
  data,
  operation,
  originalDoc,
  req,
}) => {
  if (!data?.date || !data.title) return data
  const generating =
    operation === 'create' ? !(data.generateSlug === false && data.slug) : !!data.generateSlug
  if (data.slug && !generating) return data

  const plain = sermonSlug(data.date, data.title)
  const ending = (suffix: string) =>
    `${plain.slice(0, SLUG_LENGTH - suffix.length).replace(/-+$/, '')}${suffix}`
  const service = data.service ? `-${data.service}` : ''
  const candidates = [plain, ...(service ? [ending(service)] : [])]
  for (let n = 2; n <= 9; n++) candidates.push(ending(`${service}-${n}`))
  const id = originalDoc?.id
  const { docs } = await req.payload.find({
    collection: 'sermons',
    // The sermons themselves, published or not: the slug is unique among them
    where: {
      and: [
        { slug: { in: candidates } },
        ...(id !== undefined ? [{ id: { not_equals: id } }] : []),
      ],
    },
    select: { slug: true },
    depth: 0,
    limit: candidates.length,
    pagination: false,
    overrideAccess: true,
    req,
  })
  const taken = new Set(docs.map((doc) => doc.slug))
  // With all of them taken, the plain one, which the save then says is taken
  const slug = candidates.find((candidate) => !taken.has(candidate)) ?? plain
  return slug === plain ? { ...data, slug } : { ...data, slug, generateSlug: false }
}

export const Sermons: CollectionConfig<'sermons'> = {
  slug: 'sermons',
  access: {
    create: editorsOf('sermons'),
    delete: editorsOf('sermons'),
    read: publishedOrReadersOf('sermons'),
    readVersions: readersOf('sermons'),
    update: editorsOf('sermons'),
  },
  defaultPopulate: {
    title: true,
    slug: true,
    date: true,
  },
  defaultSort: '-date',
  endpoints: [
    possibleDuplicatesEndpoint,
    voiceMatchesEndpoint,
    voiceCheckEndpoint,
    voiceConfirmEndpoint,
  ],
  admin: {
    hidden: hiddenUnlessReader('sermons'),
    group: MENU_GROUPS.sermons,
    description:
      'Each sermon’s page, and its place in the lists and the podcast. Fill in the date, ' +
      'service and speaker, add any passages, upload the recording under Audio if there is ' +
      'one, then Publish, or schedule it. Preview shows the page before it’s published.',
    useAsTitle: 'title',
    defaultColumns: ['title', 'date', 'speaker', 'series', '_status'],
    listSearchableFields: ['title', 'searchText'],
    preview: (data, { req }) =>
      generatePreviewPath({
        slug: data?.slug as string,
        collection: 'sermons',
        req,
      }),
  },
  fields: [
    {
      name: 'title',
      type: 'text',
      label: 'Title',
      required: true,
      maxLength: 200,
      admin: { description: 'Shown on its page, in the lists and in the podcast.' },
    },
    {
      type: 'row',
      fields: [
        {
          name: 'date',
          type: 'date',
          required: true,
          index: true,
          admin: {
            date: { pickerAppearance: 'dayOnly', displayFormat: 'MMMM d, yyyy' },
            description: 'The day it was preached. Its service sets the time.',
            // A day after today is allowed (drafts and Schedule Publish say when it's on the
            // site), but a mistyped year would put it first everywhere, so it's pointed out
            components: { afterInput: [futureDateWarning(FUTURE_SERMON_WARNING)] },
          },
        },
        {
          name: 'service',
          type: 'select',
          defaultValue: 'morning',
          options: SERVICES.map(({ value, label }) => ({ value, label })),
        },
      ],
    },
    {
      type: 'row',
      fields: [
        {
          name: 'speaker',
          type: 'relationship',
          label: 'Speaker',
          relationTo: 'speakers',
          index: true,
          admin: {
            description: 'Who preached. To add someone new, use the + beside it.',
          },
        },
        {
          name: 'series',
          type: 'relationship',
          label: 'Series',
          relationTo: 'series',
          index: true,
          admin: {
            description: 'Optional. The series it’s part of. To start one, use the + beside it.',
          },
        },
      ],
    },
    {
      // Who the recording sounds like, under the speaker it may suggest
      name: 'voiceSuggestions',
      type: 'ui',
      admin: {
        disableListColumn: true,
        components: { Field: '@/collections/Sermons/VoiceSuggestions#VoiceSuggestions' },
      },
    },
    {
      name: 'passages',
      type: 'array',
      maxRows: 6,
      labels: { singular: 'Passage', plural: 'Passages' },
      admin: {
        description:
          'Optional. Leave the chapter empty for a whole book, or the verses empty for whole ' +
          'chapters.',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'book',
              type: 'select',
              label: 'Book',
              required: true,
              options: BOOKS.map(({ code, name }) => ({ value: code, label: name })),
              admin: { width: '40%' },
            },
            // Psalms has the most chapters, and Psalm 119 the most verses
            passageNumber('startChapter', 'Start chapter', 150),
            passageNumber('startVerse', 'Start verse', 176),
            passageNumber('endChapter', 'End chapter', 150),
            passageNumber('endVerse', 'End verse', 176),
          ],
        },
      ],
    },
    {
      name: 'audio',
      type: 'upload',
      label: 'Audio',
      relationTo: 'sermon-audio',
      // The audio redirect looks up which published sermon uses a recording
      index: true,
      // A recording belongs to one sermon, so a copy of a sermon starts without one
      hooks: { beforeDuplicate: [() => null] },
      admin: {
        description:
          'Optional. The recording, an MP3 or M4A. Each recording belongs to one sermon. ' +
          'Without one, its page says there’s no recording, and the podcast leaves it out.',
      },
    },
    {
      name: 'description',
      type: 'textarea',
      label: 'Description',
      maxLength: 2000,
      admin: {
        description:
          'Optional. A few sentences, shown under the player, in search results and in the ' +
          'podcast.',
      },
    },
    {
      name: 'outline',
      type: 'richText',
      label: 'Outline',
      admin: { description: 'Optional. Shown under the description.' },
    },
    {
      // Other sermons that look like this one entered twice, as the editor fills it in
      name: 'possibleDuplicates',
      type: 'ui',
      admin: {
        position: 'sidebar',
        disableListColumn: true,
        components: { Field: '@/collections/Sermons/PossibleDuplicates#PossibleDuplicates' },
      },
    },
    {
      name: 'passageLabel',
      type: 'text',
      label: 'Passages as shown',
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'Made from the passages when it’s saved, as the lists show them.',
      },
    },
    { name: 'bookKeys', type: 'number', hasMany: true, index: true, admin: derived },
    { name: 'chapterKeys', type: 'number', hasMany: true, index: true, admin: derived },
    { name: 'searchText', type: 'text', admin: derived },
    {
      name: 'legacyId',
      type: 'number',
      label: 'Id on the old site',
      index: true,
      // A copy is a new sermon, not the old site's
      hooks: { beforeDuplicate: [() => null] },
      admin: {
        readOnly: true,
        position: 'sidebar',
        // Only imported sermons have one
        condition: (data) => data?.legacyId != null,
        description:
          'The sermon’s id in the old Church Plant Media site, which it was imported from.',
      },
    },
    {
      // What podcast apps know the sermon's episode by (episodeGuid), stored so it outlives the
      // sermon's id, which moving to another database changes
      name: 'podcastGuid',
      type: 'text',
      unique: true,
      admin: { readOnly: true, hidden: true },
      hooks: {
        // A copy is a new episode, and gets a guid of its own as it's created
        beforeDuplicate: [() => null],
        beforeChange: [newEpisodeGuid],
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
            clientProps: { kind: 'sermon' },
          },
        },
      },
    },
    slugField({
      position: 'sidebar',
      // Keep a slug someone chose, or sermonAddress made with the service added (generation
      // switched off either way); otherwise build it from the date and title
      slugify: ({ data }) =>
        data?.generateSlug === false && data?.slug
          ? String(data.slug)
          : data?.date && data?.title
            ? sermonSlug(data.date, data.title)
            : undefined,
      overrides: addressSlug({
        whose: 'the sermon’s',
        example: {
          slug: '2026-12-06-grace-alone',
          path: sermonPath({ slug: '2026-12-06-grace-alone' }),
        },
        madeFrom:
          'Made from the date and title when it’s first saved, with the service added if ' +
          'another sermon has the same date and title.',
      }),
    }),
  ],
  hooks: {
    beforeOperation: [capPublicReads(), noteRestoreAsDraft],
    // The time first: the address is made from the final date
    beforeValidate: [sermonTime, sermonAddress],
    // Turning a duplicate away first saves deriving the rest. noteLiveState notes what the site
    // shows of the sermon until now, for revalidateSermon.
    beforeChange: [preventDuplicates, deriveSermonFields, noteLiveState],
    // Revalidating first, so a failure taking back a confirmation can't keep pages stale
    afterChange: [revalidateSermon, forgetSpeakerConfirmation],
    afterDelete: [revalidateSermonDelete],
  },
  versions: {
    // No autosave: each autosave writes a version
    drafts: {
      schedulePublish: true,
    },
    maxPerDoc: 10,
  },
}
