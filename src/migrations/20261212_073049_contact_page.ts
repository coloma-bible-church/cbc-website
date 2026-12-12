import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_contact_page_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__contact_page_v_version_status" AS ENUM('draft', 'published');
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'contact-page' BEFORE 'header';
  CREATE TABLE "contact_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_heading" varchar DEFAULT 'Contact Us',
  	"hero_photo_id" integer,
  	"body_intro" varchar DEFAULT 'We’d love to hear from you. Call or write to the church office, or come see us on a Sunday.',
  	"body_note" varchar DEFAULT 'Pastor William Brown is glad to meet with you. Call the church office to set up a time.',
  	"meta_description" varchar,
  	"meta_image_id" integer,
  	"_status" "enum_contact_page_status" DEFAULT 'draft',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "_contact_page_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_hero_heading" varchar DEFAULT 'Contact Us',
  	"version_hero_photo_id" integer,
  	"version_body_intro" varchar DEFAULT 'We’d love to hear from you. Call or write to the church office, or come see us on a Sunday.',
  	"version_body_note" varchar DEFAULT 'Pastor William Brown is glad to meet with you. Call the church office to set up a time.',
  	"version_meta_description" varchar,
  	"version_meta_image_id" integer,
  	"version__status" "enum__contact_page_v_version_status" DEFAULT 'draft',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean,
  	"autosave" boolean
  );
  
  ALTER TABLE "contact_page" ADD CONSTRAINT "contact_page_hero_photo_id_media_id_fk" FOREIGN KEY ("hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "contact_page" ADD CONSTRAINT "contact_page_meta_image_id_media_id_fk" FOREIGN KEY ("meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_contact_page_v" ADD CONSTRAINT "_contact_page_v_version_hero_photo_id_media_id_fk" FOREIGN KEY ("version_hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_contact_page_v" ADD CONSTRAINT "_contact_page_v_version_meta_image_id_media_id_fk" FOREIGN KEY ("version_meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "contact_page_hero_hero_photo_idx" ON "contact_page" USING btree ("hero_photo_id");
  CREATE INDEX "contact_page_meta_meta_image_idx" ON "contact_page" USING btree ("meta_image_id");
  CREATE INDEX "contact_page__status_idx" ON "contact_page" USING btree ("_status");
  CREATE INDEX "_contact_page_v_version_hero_version_hero_photo_idx" ON "_contact_page_v" USING btree ("version_hero_photo_id");
  CREATE INDEX "_contact_page_v_version_meta_version_meta_image_idx" ON "_contact_page_v" USING btree ("version_meta_image_id");
  CREATE INDEX "_contact_page_v_version_version__status_idx" ON "_contact_page_v" USING btree ("version__status");
  CREATE INDEX "_contact_page_v_created_at_idx" ON "_contact_page_v" USING btree ("created_at");
  CREATE INDEX "_contact_page_v_updated_at_idx" ON "_contact_page_v" USING btree ("updated_at");
  CREATE INDEX "_contact_page_v_latest_idx" ON "_contact_page_v" USING btree ("latest");
  CREATE INDEX "_contact_page_v_autosave_idx" ON "_contact_page_v" USING btree ("autosave");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "contact_page" CASCADE;
  DROP TABLE "_contact_page_v" CASCADE;
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'posts', 'media', 'categories', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'bulletins', 'hymns', 'redirects', 'forms', 'form-submissions', 'payload-folders', 'home-page', 'about-page', 'resources-page', 'header', 'footer', 'site-settings');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";
  DROP TYPE "public"."enum_contact_page_status";
  DROP TYPE "public"."enum__contact_page_v_version_status";`)
}
