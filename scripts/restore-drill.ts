/**
 * Part of the restore drill (.github/workflows/restore-drill.yml), run against the drill's copy of the
 * site once the newest backup is restored into it. Reports what the restored database holds, so the
 * drill can check the backup account has every file it names, and adds a temporary admin, so the
 * drill can check signing in. The copy, and the admin with it, is deleted when the drill ends.
 *
 *   DRILL_EMAIL=… DRILL_PASSWORD=… DRILL_REPORT=report.json pnpm payload run scripts/restore-drill.ts
 *
 * with DATABASE_URL and the AZURE_* settings of the copy's web app, so files are named as it names
 * them.
 */
import configPromise from '@payload-config'
import { writeFileSync } from 'fs'
import { getPayload, type CollectionSlug } from 'payload'

const { DRILL_EMAIL: email, DRILL_PASSWORD: password, DRILL_REPORT: reportPath } = process.env
if (!email?.endsWith('@example.invalid') || !password || !reportPath) {
  throw new Error('Set DRILL_EMAIL (an address at example.invalid), DRILL_PASSWORD and DRILL_REPORT')
}

const payload = await getPayload({ config: configPromise })

const COUNTED: CollectionSlug[] = [
  'users',
  'pages',
  'posts',
  'media',
  'sermons',
  'sermon-audio',
  'speakers',
  'series',
  'forms',
  'form-submissions',
]
const counts: Record<string, number> = {}
for (const collection of COUNTED) {
  counts[collection] = (await payload.count({ collection, overrideAccess: true })).totalDocs
}

// Where each upload's files are in its container: its prefix (a folder, for browser uploads) and
// name, and those of its resized images
type Upload = {
  filename?: string | null
  prefix?: string | null
  sizes?: Record<string, { filename?: string | null } | undefined> | null
}
async function storedFiles(collection: 'media' | 'sermon-audio'): Promise<string[]> {
  const { docs } = await payload.find({
    collection,
    depth: 0,
    pagination: false,
    overrideAccess: true,
  })
  return (docs as Upload[]).flatMap((doc) => {
    const names = [doc.filename, ...Object.values(doc.sizes ?? {}).map((size) => size?.filename)]
    return names.filter(Boolean).map((name) => (doc.prefix ? `${doc.prefix}/${name}` : name!))
  })
}

const report = {
  counts,
  files: { media: await storedFiles('media'), 'sermon-audio': await storedFiles('sermon-audio') },
}
writeFileSync(reportPath, JSON.stringify(report))

await payload.create({
  collection: 'users',
  data: { email, password, name: 'Restore drill', roles: ['admin'] },
  overrideAccess: true,
})
console.log(`Counted ${Object.keys(counts).length} collections and added a temporary admin`)
process.exit(0)
