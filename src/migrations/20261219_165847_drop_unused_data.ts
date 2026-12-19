import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

import { giveEditorsTheirRoles } from './20261219_033138_editors_keep_their_access'

/**
 * Removes what the site stopped using in December 2026, as the webmaster approved on 2026-12-19:
 *
 * - The old Editor role. editors_keep_their_access gave every editor the Pages, Sermons and Office
 *   roles it became, and the build before this one counts Editor as those three and never saves
 *   it. Any account that still has it gets those three (unless it has them), then loses it, and
 *   the role leaves the database's list of roles.
 * - The hidden Footer global's tables, `footer` and `footer_nav_items`, which no build has read
 *   since the footer took the Header's links, and any editing lock on it. The activity log keeps
 *   its entries about the Footer, but with no kind of item, as drop_template_tables did for the
 *   template's items: each entry's words still say what it was about.
 *
 * Two things stay in the database for one more release, because the build before this one still
 * uses them while a deploy runs (this has run by then), and again after a rollback:
 *
 * - The About page's services' old `time` column, in `about_page_services` and
 *   `_about_page_v_version_services`. Nothing shows it, but that build's config still has the
 *   hidden field, so every read of the About page names the column, and would fail without it.
 *   This build's config doesn't have it, so it never reads or writes it.
 * - 'footer' in the activity log's kinds of item (`enum_activity_item_type`). That build lists it
 *   among the kinds a Pages or Reviewer account may read (`item_type IN (…, 'footer', …)`), which
 *   PostgreSQL turns away once the type lacks it. After this, no entry has it.
 *
 * Once this build is live, a later migration drops both. migrate:create won't write it, since the
 * code (and this migration's snapshot) already lacks them: start from a blank one, with
 *
 *   ALTER TABLE "about_page_services" DROP COLUMN IF EXISTS "time";
 *   ALTER TABLE "_about_page_v_version_services" DROP COLUMN IF EXISTS "time";
 *
 * and enum_activity_item_type made again without 'footer', as the up below makes enum_users_roles.
 *
 * Destructive, by design: the Footer's old links and who had Editor are gone once this runs, and
 * the down puts back only the tables, columns and options, empty. Back up first
 * (docs/OPERATIONS.md, "Backups").
 */

/** PostgreSQL's type for a role, which the roles' column won't take text for */
const ROLE_TYPE = '"public"."enum_users_roles"'

/**
 * Gives every account that still has the old Editor role the roles it became, after its own,
 * unless it has them (as editors_keep_their_access did), then takes Editor away. `roleType` as
 * there: SQLite (in the tests) needs none. One statement each, as SQLite runs them.
 */
export const dropEditorRole = (roleType?: string): string[] => [
  giveEditorsTheirRoles(roleType),
  `DELETE FROM "users_roles" WHERE "value" = 'editor'`,
]

/** What else names the Footer: an editing lock on it, and the activity log's kind for it */
export const FORGET_FOOTER = [
  `DELETE FROM "payload_locked_documents" WHERE "global_slug" = 'footer'`,
  `UPDATE "activity" SET "item_type" = NULL WHERE "item_type" = 'footer'`,
]

export async function up({ db }: MigrateUpArgs): Promise<void> {
  for (const statement of [...dropEditorRole(ROLE_TYPE), ...FORGET_FOOTER]) {
    await db.execute(sql.raw(statement))
  }

  // As Payload generated it, less what stays for a later release (above): the About services'
  // time column, and enum_activity_item_type, which it made again without 'footer'
  await db.execute(sql`
  DROP TABLE "footer_nav_items" CASCADE;
  DROP TABLE "footer" CASCADE;
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_users_roles";
  CREATE TYPE "public"."enum_users_roles" AS ENUM('admin', 'pages', 'sermons', 'office', 'reviewer');
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE "public"."enum_users_roles" USING "value"::"public"."enum_users_roles";`)
}

/**
 * Puts back what the migration before left: the Editor option, the Footer's tables (empty), and,
 * in a database the tests made from the code rather than from the migrations, the two things the up
 * leaves for a later release. Who had Editor, and the Footer's links, don't come back.
 */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TYPE "public"."enum_users_roles" ADD VALUE 'editor';
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE IF NOT EXISTS 'footer' BEFORE 'site-settings';
  CREATE TABLE "footer_nav_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"link_label" varchar NOT NULL,
  	"link_url" varchar NOT NULL,
  	"link_new_tab" boolean
  );

  CREATE TABLE "footer" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );

  ALTER TABLE "about_page_services" ADD COLUMN IF NOT EXISTS "time" varchar;
  ALTER TABLE "_about_page_v_version_services" ADD COLUMN IF NOT EXISTS "time" varchar;
  ALTER TABLE "footer_nav_items" ADD CONSTRAINT "footer_nav_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."footer"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "footer_nav_items_order_idx" ON "footer_nav_items" USING btree ("_order");
  CREATE INDEX "footer_nav_items_parent_id_idx" ON "footer_nav_items" USING btree ("_parent_id");`)
}
