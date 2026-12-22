import type { CollectionConfig, FieldAccess, TextFieldSingleValidation } from 'payload'

import {
  FixedToolbarFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '../access/anyone'
import { addersOf, editorsOf, hiddenUnlessReader } from '../access/byRole'
import { capPublicReads } from '../hooks/capPublicReads'
import { cleanUploadedPhoto } from '../hooks/cleanUploadedPhoto'
import { altIsNeeded } from '../media/altText'
import { mediaFileEndpoint } from '../media/fileCache'
import { remakeCropsAfterFocalChange, saveFocalPointAlone } from '../media/focalPoint'
import { keepWhatIsUsed } from '../media/usage'
import { expireTags, MEDIA_TAG } from '../utilities/cacheTags'
import { MENU_GROUPS } from '../utilities/adminMenu'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const revalidateMedia = expireTags(MEDIA_TAG)

/** A photo needs words for people who can't see it; a PDF or other file doesn't */
export const validateAlt: TextFieldSingleValidation = (value, { siblingData }) =>
  altIsNeeded((siblingData as { mimeType?: unknown })?.mimeType) && !value?.trim()
    ? 'Describe the photo for people who can’t see it.'
    : true

// Set only by the website, through the Local API; from the admin or the REST API, a value sent is
// ignored
const siteOnly: FieldAccess = () => false

export const Media: CollectionConfig = {
  slug: 'media',
  folders: true,
  access: {
    // Sermons may add a speaker's or series' photo from its form (src/access/roles.ts)
    create: addersOf('media'),
    delete: editorsOf('media'),
    read: anyone,
    update: editorsOf('media'),
  },
  admin: {
    hidden: hiddenUnlessReader('media'),
    group: MENU_GROUPS.website,
    description:
      'Photos and PDFs for the website. Everything here is public: anyone can find and download ' +
      'it, linked or not, so never upload anything private (directories, giving records, names ' +
      'and addresses).',
    defaultColumns: ['filename', 'alt', 'folder', 'updatedAt'],
  },
  // Payload's file route, with how long browsers may keep each file
  endpoints: [mediaFileEndpoint],
  fields: [
    {
      name: 'alt',
      type: 'text',
      label: 'Alt text',
      validate: validateAlt,
      admin: {
        // Marked with an asterisk, like a required field, while the file is a photo
        components: { Label: '@/media/AltLabel#AltLabel' },
        description:
          'Needed for a photo; a PDF can leave it empty. What the photo shows, for people who ' +
          'can’t see it: one plain sentence, like “Children coloring at a long table in the ' +
          'fellowship hall.” Don’t start with “Photo of”.',
      },
    },
    {
      // Where the item is chosen, read from the pages, speakers, series and bulletins (../media/usage)
      name: 'usedIn',
      type: 'ui',
      admin: {
        position: 'sidebar',
        disableListColumn: true,
        components: { Field: '@/media/UsedIn#UsedIn' },
      },
    },
    {
      // A bulletin's preview, which the website made (src/bulletins/preview/make.ts): kept out of
      // the photo fields' choices (src/fields/photo.ts)
      name: 'bulletinPreview',
      type: 'checkbox',
      access: { create: siteOnly, update: siteOnly },
      admin: { hidden: true, readOnly: true, disableBulkEdit: true, disableListColumn: true },
    },
    {
      // Nothing shows it. Hidden now; a later release drops its column, once no live build has it.
      name: 'caption',
      type: 'richText',
      editor: lexicalEditor({
        features: ({ rootFeatures }) => {
          return [...rootFeatures, FixedToolbarFeature(), InlineToolbarFeature()]
        },
      }),
      admin: { hidden: true, disableListColumn: true },
    },
  ],
  hooks: {
    // A photo loses its location and camera data, and is kept as WebP, before it's stored. A save
    // that only moves the focal point doesn't process the photo at all (../media/focalPoint).
    beforeOperation: [capPublicReads(), cleanUploadedPhoto, saveFocalPointAlone],
    // Every cache that holds a photo filled in is kept under MEDIA_TAG too: the Home, About,
    // Sermons, Contact and Resources pages (cachedPageGlobal), the pages in Pages (getPage), bulletin
    // previews, and series' and speakers' own pages (getSeries, getSpeaker). Sermon lists and the
    // voice references hold none, so a photo upload or a bulletin preview leaves them be.
    afterChange: [revalidateMedia, remakeCropsAfterFocalChange],
    // Not while a page, speaker, series or anything else has it chosen
    beforeDelete: [keepWhatIsUsed],
    afterDelete: [revalidateMedia],
  },
  upload: {
    // Upload to the public/media directory in Next.js making them publicly accessible even outside of Payload
    staticDir: path.resolve(dirname, '../../public/media'),
    // No SVG: it can carry scripts, and SVG parsing is where image-processing vulnerabilities tend to be
    mimeTypes: [
      'image/jpeg',
      'image/png',
      'image/webp',
      'image/gif',
      'image/avif',
      'application/pdf',
    ],
    // The admin's Paste URL fetches the picture in the browser and uploads it, so it's cleaned like
    // any other (src/hooks/cleanUploadedPhoto.ts). Allowing no address stops the server fetching
    // one itself, from a `url` given to the REST API, which would store the file without cleaning.
    pasteURL: { allowList: [] },
    adminThumbnail: 'thumbnail',
    focalPoint: true,
    // The copies pages choose from are listed in src/media/publicUrl.ts (SAME_SHAPE). Photos
    // stored before a copy was added get it from scripts/regenerate-media-copies.ts.
    imageSizes: [
      {
        name: 'thumbnail',
        width: 300,
      },
      {
        name: 'square',
        width: 500,
        height: 500,
      },
      {
        name: 'small',
        width: 600,
      },
      {
        name: 'medium',
        width: 900,
      },
      {
        // For a photo across a phone (about 400 CSS pixels, at 2.6 to 3 screen pixels each), which
        // took the 1400 copy before
        name: 'w1200',
        width: 1200,
      },
      {
        name: 'large',
        width: 1400,
      },
      {
        // For a photo across a 1440-pixel-wide screen, which took the 1920 copy before
        name: 'w1600',
        width: 1600,
      },
      {
        name: 'xlarge',
        width: 1920,
      },
      {
        name: 'og',
        width: 1200,
        height: 630,
        crop: 'center',
      },
    ],
  },
}
