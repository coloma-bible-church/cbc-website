import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * The roles the old Editor role became, each with its place after the account's other roles.
 * Written out here, rather than read from OLD_ROLES in src/access/roles.ts, so this migration does
 * the same whatever that file says later.
 */
export const EDITOR_BECAME = ['pages', 'sermons', 'office'] as const

/**
 * Gives every account with the old Editor role Pages, Sermons and Office, after its other roles,
 * unless it has them already, so nothing changes for anyone. Its Editor role stays, since the
 * build before reads only that, and is what a failed deploy goes back to; the new build shows and
 * saves an account's roles without it. `roleType` is PostgreSQL's type for a role, which its
 * column won't take text for; SQLite (in the tests) needs none.
 */
export function giveEditorsTheirRoles(roleType?: string): string {
  const became = EDITOR_BECAME.map((role, i) =>
    i === 0 ? `SELECT 1 AS "position", '${role}' AS "role"` : `SELECT ${i + 1}, '${role}'`,
  ).join(' UNION ALL ')
  const role = roleType ? `CAST("became"."role" AS ${roleType})` : '"became"."role"'
  return `
  INSERT INTO "users_roles" ("order", "parent_id", "value")
  SELECT
    (SELECT MAX("had"."order") FROM "users_roles" AS "had" WHERE "had"."parent_id" = "editors"."parent_id")
      + "became"."position",
    "editors"."parent_id",
    ${role}
  FROM (SELECT DISTINCT "parent_id" FROM "users_roles" WHERE "value" = 'editor') AS "editors"
  CROSS JOIN (${became}) AS "became"
  WHERE NOT EXISTS (
    SELECT 1 FROM "users_roles" AS "has"
    WHERE "has"."parent_id" = "editors"."parent_id" AND CAST("has"."value" AS text) = "became"."role"
  );`
}

export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql.raw(giveEditorsTheirRoles('"public"."enum_users_roles"')))
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // The roles stay: an admin may have given or taken some away since. The migration before takes
  // them all away with their options.
}
