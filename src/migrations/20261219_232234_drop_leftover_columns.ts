import { sql, type MigrateDownArgs, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * Drops what two earlier releases took out of the code but left in the database, because the
 * build before each still read it while that release's deploy ran, and would again after a
 * rollback to it. Both releases are live now, and neither this build nor the one a failed deploy
 * of it goes back to (the calendar release, retire_site_service_times) reads any of it:
 *
 * - The About page's services' old `time` column, in `about_page_services` and
 *   `_about_page_v_version_services`, which drop_unused_data left.
 * - 'footer' among the activity log's kinds of item (`enum_activity_item_type`), which
 *   drop_unused_data left too, after clearing it from every entry. No build since has had a
 *   Footer, so none should have it now; any entry that does loses it first, as there (its words
 *   still say what it was about).
 * - The About page's services' old `service` and `name` columns, in the same two tables, and Site
 *   settings' old service times: their table, `site_settings_service_times`, and its type for a
 *   day, `enum_site_settings_service_times_day`, which retire_site_service_times left.
 *
 * migrate:create had nothing to write, since the code (and the snapshot before this one) already
 * lacks all of them, so this one is written by hand, and its snapshot is the one before. Each drop
 * says IF EXISTS, since a database the tests make from the code never had them. The kinds of item
 * are made again the way Payload changes a type's options, which leaves them as the code makes
 * them, whether 'footer' was there or not.
 *
 * Destructive, by design: the old times, names and Site settings services are gone once this runs,
 * and the down puts back only the columns, the table and the options, empty. Back up first
 * (docs/OPERATIONS.md, "Backups").
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "time";
  ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "service";
  ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "name";
  ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "time";
  ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "service";
  ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "name";
  DROP TABLE IF EXISTS "site_settings_service_times" CASCADE;
  DROP TYPE IF EXISTS "public"."enum_site_settings_service_times_day";
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  UPDATE "activity" SET "item_type" = NULL WHERE "item_type" = 'footer';
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'media', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'bulletins', 'hymns', 'messages', 'payload-folders', 'home-page', 'about-page', 'sermons-page', 'resources-page', 'contact-page', 'header', 'site-settings');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";`)
}

/**
 * Puts back the columns, the table, its type and the 'footer' option as production had them before
 * the up, all of them empty: the rows' old times, names and Site settings services don't come back.
 */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE IF NOT EXISTS 'footer' BEFORE 'site-settings';
  CREATE TYPE "public"."enum_site_settings_service_times_day" AS ENUM('sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday');
  CREATE TABLE "site_settings_service_times" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"short_name" varchar,
  	"day" "enum_site_settings_service_times_day" DEFAULT 'sunday' NOT NULL,
  	"time" varchar NOT NULL
  );

  ALTER TABLE "about_page_services" ADD COLUMN IF NOT EXISTS "time" varchar;
  ALTER TABLE "about_page_services" ADD COLUMN IF NOT EXISTS "service" varchar;
  ALTER TABLE "about_page_services" ADD COLUMN IF NOT EXISTS "name" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN IF NOT EXISTS "time" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN IF NOT EXISTS "service" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN IF NOT EXISTS "name" varchar;
  ALTER TABLE "site_settings_service_times" ADD CONSTRAINT "site_settings_service_times_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."site_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "site_settings_service_times_order_idx" ON "site_settings_service_times" USING btree ("_order");
  CREATE INDEX "site_settings_service_times_parent_id_idx" ON "site_settings_service_times" USING btree ("_parent_id");`)
}
