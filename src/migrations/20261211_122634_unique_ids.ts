import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE UNIQUE INDEX "sermons_podcast_guid_idx" ON "sermons" USING btree ("podcast_guid");
  CREATE INDEX "_sermons_v_version_version_podcast_guid_idx" ON "_sermons_v" USING btree ("version_podcast_guid");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP INDEX "sermons_podcast_guid_idx";
  DROP INDEX "_sermons_v_version_version_podcast_guid_idx";`)
}
