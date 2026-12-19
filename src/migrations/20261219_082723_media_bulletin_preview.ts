import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Marks the Media items that are bulletins' previews, which the website made, so photo fields
 * stop offering them (src/fields/photo.ts). New previews are marked as they're made
 * (src/bulletins/preview/make.ts). The same SQL works on SQLite, which the tests run it on.
 */
export const MARK_BULLETIN_PREVIEWS = `
  UPDATE "media" SET "bulletin_preview" = true
  WHERE "id" IN (SELECT "preview_id" FROM "bulletins" WHERE "preview_id" IS NOT NULL);`

// Adds only a column, which the build before never reads, so a failed deploy can go back to it
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "media" ADD COLUMN "bulletin_preview" boolean;`)
  await db.execute(sql.raw(MARK_BULLETIN_PREVIEWS))
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "media" DROP COLUMN "bulletin_preview";`)
}
