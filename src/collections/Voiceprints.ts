import type { CollectionConfig } from 'payload'

/**
 * Each recording's voiceprints, for suggesting who preached (src/sermons/voice). Derived data, like
 * a cache: the recordings and the speakers editors confirm are what matter, so any of these can be
 * deleted and made again. Voiceprints identify people, so nobody reads them through the API or
 * sees them in the admin; the site's own code uses them, and they go when their recording does.
 */
export const Voiceprints: CollectionConfig<'voiceprints'> = {
  slug: 'voiceprints',
  access: {
    create: () => false,
    delete: () => false,
    read: () => false,
    update: () => false,
  },
  admin: {
    hidden: true,
  },
  fields: [
    {
      name: 'recording',
      type: 'relationship',
      relationTo: 'sermon-audio',
      required: true,
      index: true,
      maxDepth: 0,
    },
    {
      // The model's SHA-256: voiceprints from different models can't be compared
      name: 'model',
      type: 'text',
      required: true,
      index: true,
    },
    {
      // How the recording was sampled (SLICING in src/sermons/voice/voiceprint.ts)
      name: 'slicing',
      type: 'text',
      required: true,
    },
    {
      // Each stretch's voiceprint, as base64 float32s
      name: 'slices',
      type: 'text',
    },
    {
      // The recording's voice, from its stretches
      name: 'voice',
      type: 'text',
    },
    {
      // Why there's no voice, e.g. a recording that isn't an MP3
      name: 'error',
      type: 'text',
    },
  ],
}
