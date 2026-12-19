import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * The service times leave Site settings, and the About page's services their old `service` (the
 * id of a Site settings service) and `name`: the site's service names and times come from the
 * church's Google Calendar now (20261219_204445_about_services_from_calendar pointed each About row
 * at its service there). The code, and this migration's snapshot, no longer have them.
 *
 * Release 1 of 2, so this changes nothing in the database. Payload generated statements that drop
 * the `site_settings_service_times` table, its `enum_site_settings_service_times_day` type, and the
 * `service` and `name` columns of `about_page_services` and `_about_page_v_version_services` (and,
 * on the way down, make them again); they're taken out. The build before this one still has those
 * fields in its config, hidden or not, so Payload names their table and columns whenever it reads
 * Site settings or the About page: dropped while that build is live during a deploy (this runs
 * first), or after a rollback to it, every such read would fail. They're all nullable or in a
 * table this build never writes, so this build's saves work with them left in place.
 *
 * Once this build is live, a later migration drops them. migrate:create won't write it, since the
 * code (and this snapshot) already lacks them: start from a blank one, with IF EXISTS, as a
 * database the tests make from the code never had them:
 *
 *   ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "service";
 *   ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "name";
 *   ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "service";
 *   ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "name";
 *   DROP TABLE IF EXISTS "site_settings_service_times" CASCADE;
 *   DROP TYPE IF EXISTS "public"."enum_site_settings_service_times_day";
 *
 * and take the table out of scripts/staging-sanitize.sql in the same pull request.
 */

export async function up(_: MigrateUpArgs): Promise<void> {
  // Nothing: what Payload generated here, the drops above, waits for a later release
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // Nothing: the up dropped nothing, so the table, type and columns are all still there
}
