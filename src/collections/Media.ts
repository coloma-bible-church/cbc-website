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
import { authenticated } from '../access/authenticated'
import { capPublicReads } from '../hooks/capPublicReads'
import { revalidateSermonLists } from './Sermons/hooks/revalidateSermon'

const filename = fileURLToPath(import.meta.url)
const dirname = path.dirname(filename)

/**
 * Cached pages that hold photos from Media filled in, with their alt text and focal point, are
 * also cached under this tag, so a changed photo shows on them: the home page, for one.
 */
export const MEDIA_TAG = 'media'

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
    create: authenticated,
    delete: authenticated,
    read: anyone,
    update: authenticated,
  },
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
    beforeOperation: [capPublicReads()],
    // Series images and speaker photos appear on cached sermon pages, and photos on the home page
    afterChange: [revalidateSermonLists, revalidateMedia],
    afterDelete: [revalidateSermonLists, revalidateMedia],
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
