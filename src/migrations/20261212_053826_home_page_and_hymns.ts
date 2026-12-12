import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_home_page_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__home_page_v_version_status" AS ENUM('draft', 'published');
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'hymns' BEFORE 'redirects';
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'home-page' BEFORE 'header';
  CREATE TABLE "hymns" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar NOT NULL,
  	"youtube_url" varchar,
  	"introduced" timestamp(3) with time zone NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL
  );
  
  CREATE TABLE "home_page_hero_buttons" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"label" varchar,
  	"url" varchar
  );
  
  CREATE TABLE "home_page_what_to_expect_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "home_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_heading" varchar DEFAULT 'For the Glory of God',
  	"hero_photo_id" integer,
  	"mission" varchar DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  	"what_to_expect_heading" varchar DEFAULT 'What to Expect',
  	"what_to_expect_intro" varchar DEFAULT 'When we gather, we seek to hear from God and respond to him. You can expect:',
  	"what_to_expect_button_label" varchar DEFAULT 'What We Believe',
  	"what_to_expect_button_url" varchar DEFAULT '/about#beliefs',
  	"what_to_expect_photo_id" integer,
  	"community_heading" varchar DEFAULT 'Our Community',
  	"community_text" varchar DEFAULT 'Join us! We would love to have you.',
  	"panels_bulletin_heading" varchar DEFAULT 'This Week’s Bulletin',
  	"panels_sermon_heading" varchar DEFAULT 'Most Recent Sermon',
  	"panels_hymns_heading" varchar DEFAULT 'New Hymns',
  	"meta_description" varchar,
  	"meta_image_id" integer,
  	"_status" "enum_home_page_status" DEFAULT 'draft',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "home_page_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"media_id" integer
  );
  
  CREATE TABLE "_home_page_v_version_hero_buttons" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"label" varchar,
  	"url" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_home_page_v_version_what_to_expect_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_home_page_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_hero_heading" varchar DEFAULT 'For the Glory of God',
  	"version_hero_photo_id" integer,
  	"version_mission" varchar DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  	"version_what_to_expect_heading" varchar DEFAULT 'What to Expect',
  	"version_what_to_expect_intro" varchar DEFAULT 'When we gather, we seek to hear from God and respond to him. You can expect:',
  	"version_what_to_expect_button_label" varchar DEFAULT 'What We Believe',
  	"version_what_to_expect_button_url" varchar DEFAULT '/about#beliefs',
  	"version_what_to_expect_photo_id" integer,
  	"version_community_heading" varchar DEFAULT 'Our Community',
  	"version_community_text" varchar DEFAULT 'Join us! We would love to have you.',
  	"version_panels_bulletin_heading" varchar DEFAULT 'This Week’s Bulletin',
  	"version_panels_sermon_heading" varchar DEFAULT 'Most Recent Sermon',
  	"version_panels_hymns_heading" varchar DEFAULT 'New Hymns',
  	"version_meta_description" varchar,
  	"version_meta_image_id" integer,
  	"version__status" "enum__home_page_v_version_status" DEFAULT 'draft',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean,
  	"autosave" boolean
  );
  
  CREATE TABLE "_home_page_v_rels" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"order" integer,
  	"parent_id" integer NOT NULL,
  	"path" varchar NOT NULL,
  	"media_id" integer
  );
  
  ALTER TABLE "payload_locked_documents_rels" ADD COLUMN "hymns_id" integer;
  ALTER TABLE "site_settings_service_times" ADD COLUMN "short_name" varchar;
  -- The saved services, made from the defaults, get the defaults' short names (the home page's corner)
  UPDATE "site_settings_service_times" SET "short_name" = CASE "name"
  	WHEN 'Sunday Morning Worship' THEN 'Sun. Morning'
  	WHEN 'Sunday Evening Worship' THEN 'Sun. Evening'
  	WHEN 'Wednesday Evening Bible Study and Prayer Meeting' THEN 'Wed. Evening'
  	END
  	WHERE "short_name" IS NULL AND "name" IN ('Sunday Morning Worship', 'Sunday Evening Worship', 'Wednesday Evening Bible Study and Prayer Meeting');
  ALTER TABLE "home_page_hero_buttons" ADD CONSTRAINT "home_page_hero_buttons_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."home_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "home_page_what_to_expect_items" ADD CONSTRAINT "home_page_what_to_expect_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."home_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "home_page" ADD CONSTRAINT "home_page_hero_photo_id_media_id_fk" FOREIGN KEY ("hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "home_page" ADD CONSTRAINT "home_page_what_to_expect_photo_id_media_id_fk" FOREIGN KEY ("what_to_expect_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "home_page" ADD CONSTRAINT "home_page_meta_image_id_media_id_fk" FOREIGN KEY ("meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "home_page_rels" ADD CONSTRAINT "home_page_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."home_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "home_page_rels" ADD CONSTRAINT "home_page_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_home_page_v_version_hero_buttons" ADD CONSTRAINT "_home_page_v_version_hero_buttons_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_home_page_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_home_page_v_version_what_to_expect_items" ADD CONSTRAINT "_home_page_v_version_what_to_expect_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_home_page_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_home_page_v" ADD CONSTRAINT "_home_page_v_version_hero_photo_id_media_id_fk" FOREIGN KEY ("version_hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_home_page_v" ADD CONSTRAINT "_home_page_v_version_what_to_expect_photo_id_media_id_fk" FOREIGN KEY ("version_what_to_expect_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_home_page_v" ADD CONSTRAINT "_home_page_v_version_meta_image_id_media_id_fk" FOREIGN KEY ("version_meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_home_page_v_rels" ADD CONSTRAINT "_home_page_v_rels_parent_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."_home_page_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_home_page_v_rels" ADD CONSTRAINT "_home_page_v_rels_media_fk" FOREIGN KEY ("media_id") REFERENCES "public"."media"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "hymns_introduced_idx" ON "hymns" USING btree ("introduced");
  CREATE INDEX "hymns_updated_at_idx" ON "hymns" USING btree ("updated_at");
  CREATE INDEX "hymns_created_at_idx" ON "hymns" USING btree ("created_at");
  CREATE INDEX "home_page_hero_buttons_order_idx" ON "home_page_hero_buttons" USING btree ("_order");
  CREATE INDEX "home_page_hero_buttons_parent_id_idx" ON "home_page_hero_buttons" USING btree ("_parent_id");
  CREATE INDEX "home_page_what_to_expect_items_order_idx" ON "home_page_what_to_expect_items" USING btree ("_order");
  CREATE INDEX "home_page_what_to_expect_items_parent_id_idx" ON "home_page_what_to_expect_items" USING btree ("_parent_id");
  CREATE INDEX "home_page_hero_hero_photo_idx" ON "home_page" USING btree ("hero_photo_id");
  CREATE INDEX "home_page_what_to_expect_what_to_expect_photo_idx" ON "home_page" USING btree ("what_to_expect_photo_id");
  CREATE INDEX "home_page_meta_meta_image_idx" ON "home_page" USING btree ("meta_image_id");
  CREATE INDEX "home_page__status_idx" ON "home_page" USING btree ("_status");
  CREATE INDEX "home_page_rels_order_idx" ON "home_page_rels" USING btree ("order");
  CREATE INDEX "home_page_rels_parent_idx" ON "home_page_rels" USING btree ("parent_id");
  CREATE INDEX "home_page_rels_path_idx" ON "home_page_rels" USING btree ("path");
  CREATE INDEX "home_page_rels_media_id_idx" ON "home_page_rels" USING btree ("media_id");
  CREATE INDEX "_home_page_v_version_hero_buttons_order_idx" ON "_home_page_v_version_hero_buttons" USING btree ("_order");
  CREATE INDEX "_home_page_v_version_hero_buttons_parent_id_idx" ON "_home_page_v_version_hero_buttons" USING btree ("_parent_id");
  CREATE INDEX "_home_page_v_version_what_to_expect_items_order_idx" ON "_home_page_v_version_what_to_expect_items" USING btree ("_order");
  CREATE INDEX "_home_page_v_version_what_to_expect_items_parent_id_idx" ON "_home_page_v_version_what_to_expect_items" USING btree ("_parent_id");
  CREATE INDEX "_home_page_v_version_hero_version_hero_photo_idx" ON "_home_page_v" USING btree ("version_hero_photo_id");
  CREATE INDEX "_home_page_v_version_what_to_expect_version_what_to_expe_idx" ON "_home_page_v" USING btree ("version_what_to_expect_photo_id");
  CREATE INDEX "_home_page_v_version_meta_version_meta_image_idx" ON "_home_page_v" USING btree ("version_meta_image_id");
  CREATE INDEX "_home_page_v_version_version__status_idx" ON "_home_page_v" USING btree ("version__status");
  CREATE INDEX "_home_page_v_created_at_idx" ON "_home_page_v" USING btree ("created_at");
  CREATE INDEX "_home_page_v_updated_at_idx" ON "_home_page_v" USING btree ("updated_at");
  CREATE INDEX "_home_page_v_latest_idx" ON "_home_page_v" USING btree ("latest");
  CREATE INDEX "_home_page_v_autosave_idx" ON "_home_page_v" USING btree ("autosave");
  CREATE INDEX "_home_page_v_rels_order_idx" ON "_home_page_v_rels" USING btree ("order");
  CREATE INDEX "_home_page_v_rels_parent_idx" ON "_home_page_v_rels" USING btree ("parent_id");
  CREATE INDEX "_home_page_v_rels_path_idx" ON "_home_page_v_rels" USING btree ("path");
  CREATE INDEX "_home_page_v_rels_media_id_idx" ON "_home_page_v_rels" USING btree ("media_id");
  ALTER TABLE "payload_locked_documents_rels" ADD CONSTRAINT "payload_locked_documents_rels_hymns_fk" FOREIGN KEY ("hymns_id") REFERENCES "public"."hymns"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "payload_locked_documents_rels_hymns_id_idx" ON "payload_locked_documents_rels" USING btree ("hymns_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "hymns" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "home_page_hero_buttons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "home_page_what_to_expect_items" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "home_page" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "home_page_rels" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_home_page_v_version_hero_buttons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_home_page_v_version_what_to_expect_items" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_home_page_v" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_home_page_v_rels" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "hymns" CASCADE;
  DROP TABLE "home_page_hero_buttons" CASCADE;
  DROP TABLE "home_page_what_to_expect_items" CASCADE;
  DROP TABLE "home_page" CASCADE;
  DROP TABLE "home_page_rels" CASCADE;
  DROP TABLE "_home_page_v_version_hero_buttons" CASCADE;
  DROP TABLE "_home_page_v_version_what_to_expect_items" CASCADE;
  DROP TABLE "_home_page_v" CASCADE;
  DROP TABLE "_home_page_v_rels" CASCADE;
  ALTER TABLE "payload_locked_documents_rels" DROP CONSTRAINT "payload_locked_documents_rels_hymns_fk";
  
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'posts', 'media', 'categories', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'bulletins', 'redirects', 'forms', 'form-submissions', 'payload-folders', 'header', 'footer', 'site-settings');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";
  DROP INDEX "payload_locked_documents_rels_hymns_id_idx";
  ALTER TABLE "payload_locked_documents_rels" DROP COLUMN "hymns_id";
  ALTER TABLE "site_settings_service_times" DROP COLUMN "short_name";
  DROP TYPE "public"."enum_home_page_status";
  DROP TYPE "public"."enum__home_page_v_version_status";`)
}
