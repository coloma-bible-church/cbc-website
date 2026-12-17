import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

// Site settings' services until it's first saved, with the ids they keep when it is
// (DEFAULT_SERVICE_TIMES in src/SiteSettings/format.ts)
const DEFAULT_SITE_SERVICES = [
  { id: 'sunday-school', name: 'Sunday School' },
  { id: 'sunday-morning-worship', name: 'Sunday Morning Worship' },
  { id: 'sunday-evening-worship', name: 'Sunday Evening Worship' },
  { id: 'wednesday-evening', name: 'Wednesday Evening Bible Study and Prayer Meeting' },
]

type AboutRow = { id: number | string; name: string | null }
type SiteService = { id: string; name: string | null }

const sameName = (name: string | null | undefined) => (name ?? '').trim().toLowerCase()

/**
 * Each About service's Site settings service: the first with the same name, whatever its case or
 * spaces at either end. A row with no match is left out, and the admin asks an editor to pick one.
 */
export function matchServices(rows: AboutRow[], services: SiteService[]) {
  return rows.flatMap((row) => {
    const name = sameName(row.name)
    const service = name ? services.find((s) => sameName(s.name) === name) : undefined
    return service ? [{ id: row.id, service: service.id }] : []
  })
}

/**
 * Points each About service without one, published and in every saved version, at the Site
 * settings service of the same name: a saved one, or one of the defaults if Site settings was never
 * saved, as the site reads it then.
 */
export async function fillServices(db: MigrateUpArgs['db']): Promise<void> {
  const saved = (await db.execute(sql`SELECT 1 FROM "site_settings" LIMIT 1`)).rows.length > 0
  const services = saved
    ? ((
        await db.execute(
          sql`SELECT "id", "name" FROM "site_settings_service_times" ORDER BY "_parent_id", "_order"`,
        )
      ).rows as SiteService[])
    : DEFAULT_SITE_SERVICES
  for (const table of ['about_page_services', '_about_page_v_version_services']) {
    const rows = (
      await db.execute(
        sql`SELECT "id", "name" FROM ${sql.identifier(table)} WHERE "service" IS NULL`,
      )
    ).rows as AboutRow[]
    const matches = matchServices(rows, services)
    for (const service of new Set(matches.map((match) => match.service))) {
      const ids = matches.filter((match) => match.service === service).map(({ id }) => sql`${id}`)
      await db.execute(
        sql`UPDATE ${sql.identifier(table)} SET "service" = ${service} WHERE "id" IN (${sql.join(ids, sql`, `)})`,
      )
    }
  }
}

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  // Release 1 of 2: the About page's services pick their Site settings service. Their own "time"
  // column stays, unread, for the build before this one; a later migration drops it.
  await db.execute(sql`
   ALTER TABLE "about_page_services" ADD COLUMN "service" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN "service" varchar;`)
  await fillServices(db)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "about_page_services" DROP COLUMN "service";
  ALTER TABLE "_about_page_v_version_services" DROP COLUMN "service";`)
}
