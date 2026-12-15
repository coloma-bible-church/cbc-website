import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'bulletinPreviews' BEFORE 'schedulePublish';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'bulletinPreviews' BEFORE 'schedulePublish';
  ALTER TABLE "bulletins" ADD COLUMN "preview_id" integer;
  ALTER TABLE "bulletins" ADD COLUMN "preview_due" boolean DEFAULT true;
  ALTER TABLE "bulletins" ADD COLUMN "preview_tries" numeric DEFAULT 0;
  ALTER TABLE "bulletins" ADD COLUMN "preview_retry_at" timestamp(3) with time zone;
  ALTER TABLE "bulletins" ADD CONSTRAINT "bulletins_preview_id_media_id_fk" FOREIGN KEY ("preview_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "bulletins_preview_idx" ON "bulletins" USING btree ("preview_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "bulletins" DROP CONSTRAINT "bulletins_preview_id_media_id_fk";
  
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'snapshotBulletin', 'schedulePublish');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'snapshotBulletin', 'schedulePublish');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  DROP INDEX "bulletins_preview_idx";
  ALTER TABLE "bulletins" DROP COLUMN "preview_id";
  ALTER TABLE "bulletins" DROP COLUMN "preview_due";
  ALTER TABLE "bulletins" DROP COLUMN "preview_tries";
  ALTER TABLE "bulletins" DROP COLUMN "preview_retry_at";`)
}
