import type { MigrateDownArgs, MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * Recordings no longer say whether their background noise was reduced, since it never is now
 * (src/sermons/sound/recipe.ts). The code, and this migration's snapshot, no longer have the field.
 *
 * Changes nothing in the database: the build before still names the field's column whenever it reads
 * a recording, so the statement Payload wrote to drop it is taken out. Once this build is live, a
 * later migration, written by hand, drops it:
 *
 *   ALTER TABLE "sermon_audio" DROP COLUMN IF EXISTS "cleaned_noise_reduced";
 */

export async function up(_: MigrateUpArgs): Promise<void> {
  // Nothing: the drop waits for a later release
}

export async function down(_: MigrateDownArgs): Promise<void> {
  // Nothing: the up dropped nothing
}
