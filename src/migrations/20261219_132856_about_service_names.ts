import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Site settings' services until it's first saved, with the ids they keep when it is
// (DEFAULT_SERVICE_TIMES in src/SiteSettings/format.ts). Written out here, so this migration does
// the same whatever that file says later.
const DEFAULT_SITE_SERVICES = [
  { id: 'sunday-school', name: 'Sunday School' },
  { id: 'sunday-morning-worship', name: 'Sunday Morning Worship' },
  { id: 'sunday-evening-worship', name: 'Sunday Evening Worship' },
  { id: 'wednesday-evening', name: 'Wednesday Evening Bible Study and Prayer Meeting' },
]

/** The About page's service rows, published and in the versions (drafts and autosaves too) */
const TABLES = ['about_page_services', '_about_page_v_version_services'] as const

type AboutRow = { id: number | string; name: string | null; service: string | null }
type SiteService = { id: string; name: string | null }

const sameName = (name: string | null | undefined) => (name ?? '').trim().toLowerCase()

/**
 * The rows whose own name is the name of the Site settings service they pick, whatever its case or
 * spaces at either end: emptied, they show that service's name, and follow a rename there. A row
 * with a name of its own, or whose service is gone from Site settings, keeps its name.
 */
export function namesToEmpty(rows: AboutRow[], services: SiteService[]): AboutRow['id'][] {
  return rows.flatMap((row) => {
    const name = sameName(row.name)
    const service = row.service ? services.find(({ id }) => id === row.service) : undefined
    return name && service && sameName(service.name) === name ? [row.id] : []
  })
}

/**
 * Empties each About service's name that only repeats its Site settings service's, published and in
 * every saved version: against Site settings as saved or, if it was never saved, its defaults, as
 * the site reads it then.
 */
export async function emptyServiceNames(db: MigrateUpArgs['db']): Promise<void> {
  const saved = (await db.execute(sql`SELECT 1 FROM "site_settings" LIMIT 1`)).rows.length > 0
  const services = saved
    ? ((await db.execute(sql`SELECT "id", "name" FROM "site_settings_service_times"`))
        .rows as SiteService[])
    : DEFAULT_SITE_SERVICES
  for (const table of TABLES) {
    const rows = (
      await db.execute(
        sql`SELECT "id", "name", "service" FROM ${sql.identifier(table)} WHERE "name" IS NOT NULL AND "service" IS NOT NULL`,
      )
    ).rows as AboutRow[]
    const ids = namesToEmpty(rows, services)
    // A few hundred at a time, well within what one statement may hold
    for (let start = 0; start < ids.length; start += 500) {
      const some = ids.slice(start, start + 500).map((id) => sql`${id}`)
      await db.execute(
        sql`UPDATE ${sql.identifier(table)} SET "name" = NULL WHERE "id" IN (${sql.join(some, sql`, `)})`,
      )
    }
  }
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  // Release 2 of 2 for the About page's service names (20261217_053325 was the first): the build
  // before this one already shows Site settings' name for a row without one of its own, so it's
  // unaffected while this runs.
  await emptyServiceNames(db)
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // Nothing to undo: an emptied row shows its service's name from Site settings, which its own name
  // only repeated, and the build before this one does the same.
}
