import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_sermons_page_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__sermons_page_v_version_status" AS ENUM('draft', 'published');
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'sermons-page' BEFORE 'resources-page';
  CREATE TABLE "sermons_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_heading" varchar DEFAULT 'Listen Now',
  	"hero_photo_id" integer,
  	"latest_heading" varchar DEFAULT 'Latest Sermon',
  	"latest_intro" varchar DEFAULT 'Listen to our latest sermon here.',
  	"archive_heading" varchar DEFAULT 'Sermon Archive',
  	"archive_intro" varchar,
  	"meta_description" varchar,
  	"meta_image_id" integer,
  	"_status" "enum_sermons_page_status" DEFAULT 'draft',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "_sermons_page_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_hero_heading" varchar DEFAULT 'Listen Now',
  	"version_hero_photo_id" integer,
  	"version_latest_heading" varchar DEFAULT 'Latest Sermon',
  	"version_latest_intro" varchar DEFAULT 'Listen to our latest sermon here.',
  	"version_archive_heading" varchar DEFAULT 'Sermon Archive',
  	"version_archive_intro" varchar,
  	"version_meta_description" varchar,
  	"version_meta_image_id" integer,
  	"version__status" "enum__sermons_page_v_version_status" DEFAULT 'draft',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean,
  	"autosave" boolean
  );
  
  ALTER TABLE "sermons_page" ADD CONSTRAINT "sermons_page_hero_photo_id_media_id_fk" FOREIGN KEY ("hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "sermons_page" ADD CONSTRAINT "sermons_page_meta_image_id_media_id_fk" FOREIGN KEY ("meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_sermons_page_v" ADD CONSTRAINT "_sermons_page_v_version_hero_photo_id_media_id_fk" FOREIGN KEY ("version_hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_sermons_page_v" ADD CONSTRAINT "_sermons_page_v_version_meta_image_id_media_id_fk" FOREIGN KEY ("version_meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "sermons_page_hero_hero_photo_idx" ON "sermons_page" USING btree ("hero_photo_id");
  CREATE INDEX "sermons_page_meta_meta_image_idx" ON "sermons_page" USING btree ("meta_image_id");
  CREATE INDEX "sermons_page__status_idx" ON "sermons_page" USING btree ("_status");
  CREATE INDEX "_sermons_page_v_version_hero_version_hero_photo_idx" ON "_sermons_page_v" USING btree ("version_hero_photo_id");
  CREATE INDEX "_sermons_page_v_version_meta_version_meta_image_idx" ON "_sermons_page_v" USING btree ("version_meta_image_id");
  CREATE INDEX "_sermons_page_v_version_version__status_idx" ON "_sermons_page_v" USING btree ("version__status");
  CREATE INDEX "_sermons_page_v_created_at_idx" ON "_sermons_page_v" USING btree ("created_at");
  CREATE INDEX "_sermons_page_v_updated_at_idx" ON "_sermons_page_v" USING btree ("updated_at");
  CREATE INDEX "_sermons_page_v_latest_idx" ON "_sermons_page_v" USING btree ("latest");
  CREATE INDEX "_sermons_page_v_autosave_idx" ON "_sermons_page_v" USING btree ("autosave");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "sermons_page" CASCADE;
  DROP TABLE "_sermons_page_v" CASCADE;
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'posts', 'media', 'categories', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'bulletins', 'hymns', 'messages', 'redirects', 'forms', 'form-submissions', 'payload-folders', 'home-page', 'about-page', 'resources-page', 'contact-page', 'header', 'footer', 'site-settings');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";
  DROP TYPE "public"."enum_sermons_page_status";
  DROP TYPE "public"."enum__sermons_page_v_version_status";`)
}
