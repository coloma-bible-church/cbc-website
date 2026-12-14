import { getPayload } from 'payload'

// Imported when first needed, so a module using this can load (in tests, say) before the database
// is chosen
export const payloadClient = async () =>
  getPayload({ config: (await import('@payload-config')).default })
