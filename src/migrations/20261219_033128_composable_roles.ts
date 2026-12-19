import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * The roles that combine (src/access/roles.ts): Pages, Sermons, Office and Reviewer join Admin and
 * the old Editor. Only adds: the build before still runs while this does (in the deploy's
 * preflight), and reads only Admin and Editor. The next migration, editors_keep_their_access, gives
 * every editor the new roles; it's separate because PostgreSQL can't use a new option in the
 * transaction that adds it.
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_users_roles" ADD VALUE 'pages' BEFORE 'editor';
  ALTER TYPE "public"."enum_users_roles" ADD VALUE 'sermons' BEFORE 'editor';
  ALTER TYPE "public"."enum_users_roles" ADD VALUE 'office' BEFORE 'editor';
  ALTER TYPE "public"."enum_users_roles" ADD VALUE 'reviewer' BEFORE 'editor';`)
}

export async function down({ db }: MigrateDownArgs): Promise<void> {
  // PostgreSQL can't take options out of a type, so it's made again without them, once nobody has
  // them: the build before knows only Admin and Editor
  await db.execute(sql`
   DELETE FROM "users_roles" WHERE "value" IN ('pages', 'sermons', 'office', 'reviewer');
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE text;
  DROP TYPE "public"."enum_users_roles";
  CREATE TYPE "public"."enum_users_roles" AS ENUM('admin', 'editor');
  ALTER TABLE "users_roles" ALTER COLUMN "value" SET DATA TYPE "public"."enum_users_roles" USING "value"::"public"."enum_users_roles";`)
}
