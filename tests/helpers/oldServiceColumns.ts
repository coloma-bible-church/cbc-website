import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * What the calendar release took out of the code (retire_site_service_times), and the release
 * after it dropped from the database (src/migrations/20261219_232234_drop_leftover_columns.ts):
 * the About page's services' `service` (the id of a Site settings service) and `name` columns, and
 * Site settings' service times. The older migrations that read them are tested on a database made
 * from the code, which lacks them, so their tests put them back, as they were. Plain SQL that
 * SQLite and PostgreSQL both take, one statement at a time.
 */

type Db = MigrateUpArgs['db']

/**
 * Site settings' services on a new site, with the ids they kept when it was first saved, and the
 * names the About page's four rows had by default
 */
export const OLD_SITE_SERVICES = [
  { id: 'sunday-school', name: 'Sunday School', day: 'sunday', time: '9:45 am' },
  { id: 'sunday-morning-worship', name: 'Sunday Morning Worship', day: 'sunday', time: '11:00 am' },
  { id: 'sunday-evening-worship', name: 'Sunday Evening Worship', day: 'sunday', time: '6:00 pm' },
  {
    id: 'wednesday-evening',
    name: 'Wednesday Evening Bible Study and Prayer Meeting',
    day: 'wednesday',
    time: '6:30 pm',
  },
]

/** The About page's service rows, published and in the versions */
const ABOUT_TABLES = ['about_page_services', '_about_page_v_version_services']

/**
 * Adds the About rows' `service` and `name` columns, and gives each row, published and in every
 * version, the service and name its place in the list had by default (the first row Sunday
 * School's, and so on), as publishing the defaults saved them. Call once the page is saved.
 */
export async function addOldServiceColumns(db: Db): Promise<void> {
  for (const table of ABOUT_TABLES) {
    for (const column of ['service', 'name']) {
      await db.execute(
        sql`ALTER TABLE ${sql.identifier(table)} ADD COLUMN ${sql.identifier(column)} varchar`,
      )
    }
    for (const [index, { id, name }] of OLD_SITE_SERVICES.entries()) {
      // Payload numbers a list's rows from 1
      await db.execute(
        sql`UPDATE ${sql.identifier(table)} SET "service" = ${id}, "name" = ${name} WHERE "_order" = ${index + 1}`,
      )
    }
  }
}

type OldSiteService = { id: string; name: string; day: string; time: string }

/**
 * Gives Site settings these services, in this order, as saving them did: its service times' table,
 * made if it isn't there (its day a plain text column, which is all the migrations read), and
 * filled with just these. `parent` is Site settings' row, which must already be saved.
 */
export async function saveOldSiteServices(
  db: Db,
  parent: number,
  services: OldSiteService[],
): Promise<void> {
  await db.execute(sql`CREATE TABLE IF NOT EXISTS "site_settings_service_times" (
    "_order" integer NOT NULL,
    "_parent_id" integer NOT NULL,
    "id" varchar PRIMARY KEY NOT NULL,
    "name" varchar NOT NULL,
    "short_name" varchar,
    "day" varchar NOT NULL,
    "time" varchar NOT NULL
  )`)
  await db.execute(sql`DELETE FROM "site_settings_service_times"`)
  for (const [index, { id, name, day, time }] of services.entries()) {
    await db.execute(
      sql`INSERT INTO "site_settings_service_times" ("_order", "_parent_id", "id", "name", "day", "time") VALUES (${index + 1}, ${parent}, ${id}, ${name}, ${day}, ${time})`,
    )
  }
}
