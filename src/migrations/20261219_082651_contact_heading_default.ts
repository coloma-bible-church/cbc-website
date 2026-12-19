import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * The Contact page's heading starts as "Contact", as its menu link and title say
 * (src/ContactPage/defaults.ts). Only the columns' defaults change, never a saved heading, so the
 * build before, which still runs while this does, is unaffected: Payload writes the heading it
 * means whenever it saves one.
 */
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "contact_page" ALTER COLUMN "hero_heading" SET DEFAULT 'Contact';
  ALTER TABLE "_contact_page_v" ALTER COLUMN "version_hero_heading" SET DEFAULT 'Contact';`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "contact_page" ALTER COLUMN "hero_heading" SET DEFAULT 'Contact Us';
  ALTER TABLE "_contact_page_v" ALTER COLUMN "version_hero_heading" SET DEFAULT 'Contact Us';`)
}
