import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Cleaned-up copies of recordings (src/sermons/sound): what an editor chooses, the copy in use and
 * where making it is up to, on each recording, and the job that makes them. Only adds, so the build
 * before, which still runs while this does, is unaffected. Recordings already there get nothing due:
 * scripts/clean-up-recordings.ts does those.
 */
export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TYPE "public"."enum_payload_jobs_log_task_slug" ADD VALUE 'cleanUpRecording' BEFORE 'tidyEmptyPageDrafts';
  ALTER TYPE "public"."enum_payload_jobs_task_slug" ADD VALUE 'cleanUpRecording' BEFORE 'tidyEmptyPageDrafts';
  ALTER TABLE "sermon_audio" ADD COLUMN "sound_start_at" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "sound_end_at" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "sound_use_original" boolean DEFAULT false;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_file" varchar;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_filesize" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_duration" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_made_from" varchar;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_loudness_before" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_loudness_after" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaned_noise_reduced" boolean;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_due" boolean;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_running_until" timestamp(3) with time zone;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_progress" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_tries" numeric;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_next_try_at" timestamp(3) with time zone;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_error" varchar;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_leftover" varchar;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_leftover_until" timestamp(3) with time zone;
  ALTER TABLE "sermon_audio" ADD COLUMN "cleaning_waveform" jsonb;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_log_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_log_task_slug" AS ENUM('inline', 'snapshotBulletin', 'bulletinPreviews', 'refreshCalendar', 'tidyEmptyPageDrafts', 'schedulePublish');
  ALTER TABLE "payload_jobs_log" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_log_task_slug" USING "task_slug"::"public"."enum_payload_jobs_log_task_slug";
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE text;
  DROP TYPE "public"."enum_payload_jobs_task_slug";
  CREATE TYPE "public"."enum_payload_jobs_task_slug" AS ENUM('inline', 'snapshotBulletin', 'bulletinPreviews', 'refreshCalendar', 'tidyEmptyPageDrafts', 'schedulePublish');
  ALTER TABLE "payload_jobs" ALTER COLUMN "task_slug" SET DATA TYPE "public"."enum_payload_jobs_task_slug" USING "task_slug"::"public"."enum_payload_jobs_task_slug";
  ALTER TABLE "sermon_audio" DROP COLUMN "sound_start_at";
  ALTER TABLE "sermon_audio" DROP COLUMN "sound_end_at";
  ALTER TABLE "sermon_audio" DROP COLUMN "sound_use_original";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_file";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_filesize";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_duration";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_made_from";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_loudness_before";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_loudness_after";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaned_noise_reduced";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_due";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_running_until";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_progress";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_tries";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_next_try_at";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_error";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_leftover";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_leftover_until";
  ALTER TABLE "sermon_audio" DROP COLUMN "cleaning_waveform";`)
}
