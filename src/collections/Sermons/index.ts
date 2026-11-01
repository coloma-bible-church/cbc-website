import type { CollectionConfig } from 'payload'

import { slugField } from 'payload'

import { authenticated } from '../../access/authenticated'
import { authenticatedOrPublished } from '../../access/authenticatedOrPublished'
import { BOOKS } from '../../sermons/bible'
import { newEpisodeGuid } from '../../sermons/podcast'
import { SERVICES, sermonSlug } from '../../sermons/services'
import { capPublicReads } from '../../hooks/capPublicReads'
import { generatePreviewPath } from '../../utilities/generatePreviewPath'
import { possibleDuplicatesEndpoint } from './endpoints/possibleDuplicates'
import { voiceCheckEndpoint, voiceConfirmEndpoint, voiceMatchesEndpoint } from './endpoints/voice'
import { deriveSermonFields } from './hooks/deriveSermonFields'
import { forgetSpeakerConfirmation } from './hooks/forgetSpeakerConfirmation'
import { noteRestoreAsDraft, preventDuplicates } from './hooks/preventDuplicates'
import { revalidateSermon, revalidateSermonDelete } from './hooks/revalidateSermon'

// Filled in by deriveSermonFields; kept out of the editor but still queryable
const derived = { readOnly: true, hidden: true } as const

export const Sermons: CollectionConfig<'sermons'> = {
  slug: 'sermons',
  access: {
    create: authenticated,
    delete: authenticated,
    read: authenticatedOrPublished,
    update: authenticated,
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
    group: 'Sermons',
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
      required: true,
      maxLength: 200,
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
            date: { pickerAppearance: 'dayAndTime' },
            description: 'When it was preached. The time orders sermons on the same day.',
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
          relationTo: 'speakers',
          index: true,
        },
        {
          name: 'series',
          type: 'relationship',
          relationTo: 'series',
          index: true,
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
          'Leave the chapter empty for a whole book, or the verses empty for whole chapters.',
      },
      fields: [
        {
          type: 'row',
          fields: [
            {
              name: 'book',
              type: 'select',
              required: true,
              options: BOOKS.map(({ code, name }) => ({ value: code, label: name })),
              admin: { width: '40%' },
            },
            { name: 'startChapter', type: 'number', min: 1, max: 150, admin: { width: '15%' } },
            { name: 'startVerse', type: 'number', min: 1, max: 176, admin: { width: '15%' } },
            { name: 'endChapter', type: 'number', min: 1, max: 150, admin: { width: '15%' } },
            { name: 'endVerse', type: 'number', min: 1, max: 176, admin: { width: '15%' } },
          ],
        },
      ],
    },
    {
      name: 'audio',
      type: 'upload',
      relationTo: 'sermon-audio',
      // The audio redirect looks up which published sermon uses a recording
      index: true,
      // A recording belongs to one sermon, so a copy of a sermon starts without one
      hooks: { beforeDuplicate: [() => null] },
    },
    {
      name: 'description',
      type: 'textarea',
      maxLength: 2000,
    },
    {
      name: 'outline',
      type: 'richText',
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
      admin: { readOnly: true, position: 'sidebar', description: 'Generated from the passages' },
    },
    { name: 'bookKeys', type: 'number', hasMany: true, index: true, admin: derived },
    { name: 'chapterKeys', type: 'number', hasMany: true, index: true, admin: derived },
    { name: 'searchText', type: 'text', admin: derived },
    {
      name: 'legacyId',
      type: 'number',
      index: true,
      // A copy is a new sermon, not the old site's
      hooks: { beforeDuplicate: [() => null] },
      admin: {
        readOnly: true,
        position: 'sidebar',
        description: 'The sermon’s id in the old Church Plant Media site, if imported from it',
      },
    },
    {
      // What podcast apps know the sermon's episode by (episodeGuid), stored so it outlives the
      // sermon's id, which moving to another database changes. Not unique: Cosmos DB only builds
      // a unique index on an empty collection.
      name: 'podcastGuid',
      type: 'text',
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
      // Keep a slug someone chose (generation switched off), e.g. "-pm" for a second sermon
      // with the same date and title; otherwise build it from the date and title
      slugify: ({ data }) =>
        data?.generateSlug === false && data?.slug
          ? String(data.slug)
          : data?.date && data?.title
            ? sermonSlug(data.date, data.title)
            : undefined,
    }),
  ],
  hooks: {
    beforeOperation: [capPublicReads(), noteRestoreAsDraft],
    // The slug field's own hook fills it in after the required check runs, so do it first
    beforeValidate: [
      ({ data }) =>
        data && !data.slug && data.date && data.title
          ? { ...data, slug: sermonSlug(data.date, data.title) }
          : data,
    ],
    // Turning a duplicate away first saves deriving the rest
    beforeChange: [preventDuplicates, deriveSermonFields],
    // Revalidating first, so a failure taking back a confirmation can't keep pages stale
    afterChange: [revalidateSermon, forgetSpeakerConfirmation],
    afterDelete: [revalidateSermonDelete],
  },
  versions: {
    // No autosave: each autosave writes a version, which costs Cosmos DB throughput
    drafts: {
      schedulePublish: true,
    },
    maxPerDoc: 10,
  },
}
