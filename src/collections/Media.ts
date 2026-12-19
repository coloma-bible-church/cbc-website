import type { CollectionConfig } from 'payload'

import {
  FixedToolbarFeature,
  InlineToolbarFeature,
  lexicalEditor,
} from '@payloadcms/richtext-lexical'
import { revalidateTag } from 'next/cache'
import path from 'path'
import { fileURLToPath } from 'url'

import { anyone } from '../access/anyone'
import { addersOf, editorsOf, hiddenUnlessReader } from '../access/byRole'
import { capPublicReads } from '../hooks/capPublicReads'
import { cleanUploadedPhoto } from '../hooks/cleanUploadedPhoto'
import { mediaFileEndpoint } from '../media/fileCache'
import { MEDIA_TAG } from '../utilities/cacheTags'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

const revalidateMedia = ({
  doc,
  req: { context },
}: {
  doc: unknown
  req: { context: Record<string, unknown> }
}) => {
  if (!context.disableRevalidate) revalidateTag(MEDIA_TAG, { expire: 0 })
  return doc
}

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
  },
  // Payload's file route, with how long browsers may keep each file
  endpoints: [mediaFileEndpoint],
  fields: [
    {
      name: 'alt',
      type: 'text',
      //required: true,
    },
    {
      name: 'caption',
      type: 'richText',
      editor: lexicalEditor({
        features: ({ rootFeatures }) => {
          return [...rootFeatures, FixedToolbarFeature(), InlineToolbarFeature()]
        },
      }),
    },
  ],
  hooks: {
    // A photo loses its location and camera data, and is kept as WebP, before it's stored
    beforeOperation: [capPublicReads(), cleanUploadedPhoto],
    // Every cache that holds a photo filled in is kept under MEDIA_TAG too: the Home, About,
    // Sermons, Contact and Resources pages (cachedPageGlobal), the pages in Pages (getPage), bulletin
    // previews, and series' and speakers' own pages (getSeries, getSpeaker). Sermon lists and the
    // voice references hold none, so a photo upload or a bulletin preview leaves them be.
    afterChange: [revalidateMedia],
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
        name: 'large',
        width: 1400,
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
