import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_about_page_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__about_page_v_version_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum_resources_page_status" AS ENUM('draft', 'published');
  CREATE TYPE "public"."enum__resources_page_v_version_status" AS ENUM('draft', 'published');
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'about-page' BEFORE 'header';
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'resources-page' BEFORE 'header';
  CREATE TABLE "about_page_services_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "about_page_services" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"time" varchar,
  	"photo_id" integer
  );
  
  CREATE TABLE "about_page_beliefs_articles" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"title" varchar,
  	"text" varchar
  );
  
  CREATE TABLE "about_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_heading" varchar DEFAULT 'About Our Church',
  	"hero_photo_id" integer,
  	"why_text" varchar DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  	"who_text" varchar DEFAULT 'We are a multigenerational community of believers from all walks of life who love to live in community.',
  	"beliefs_summary" varchar DEFAULT 'We believe the Bible is God’s inspired and trustworthy Word. We believe in one God, who is Father, Son and Holy Spirit, and that Jesus Christ, fully God and fully man, died for our sins, rose again, and will return. We believe the church is God’s people, who gather in local congregations to worship, learn and serve.',
  	"beliefs_full_statement_id" integer,
  	"constitution_label" varchar DEFAULT 'Read Our Constitution',
  	"constitution_file_id" integer,
  	"constitution_url" varchar DEFAULT 'https://docs.google.com/document/d/1jOdjLPckWhMZzAWKne4Kbw1KmsdU2PlCva28Kt-x8ag/preview',
  	"cta_heading" varchar DEFAULT 'Looking for a church community?',
  	"cta_button_label" varchar DEFAULT 'Get In Touch',
  	"cta_button_url" varchar DEFAULT '/contact',
  	"meta_description" varchar,
  	"meta_image_id" integer,
  	"_status" "enum_about_page_status" DEFAULT 'draft',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "_about_page_v_version_services_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_about_page_v_version_services" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"name" varchar,
  	"time" varchar,
  	"photo_id" integer,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_about_page_v_version_beliefs_articles" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar,
  	"text" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_about_page_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_hero_heading" varchar DEFAULT 'About Our Church',
  	"version_hero_photo_id" integer,
  	"version_why_text" varchar DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.',
  	"version_who_text" varchar DEFAULT 'We are a multigenerational community of believers from all walks of life who love to live in community.',
  	"version_beliefs_summary" varchar DEFAULT 'We believe the Bible is God’s inspired and trustworthy Word. We believe in one God, who is Father, Son and Holy Spirit, and that Jesus Christ, fully God and fully man, died for our sins, rose again, and will return. We believe the church is God’s people, who gather in local congregations to worship, learn and serve.',
  	"version_beliefs_full_statement_id" integer,
  	"version_constitution_label" varchar DEFAULT 'Read Our Constitution',
  	"version_constitution_file_id" integer,
  	"version_constitution_url" varchar DEFAULT 'https://docs.google.com/document/d/1jOdjLPckWhMZzAWKne4Kbw1KmsdU2PlCva28Kt-x8ag/preview',
  	"version_cta_heading" varchar DEFAULT 'Looking for a church community?',
  	"version_cta_button_label" varchar DEFAULT 'Get In Touch',
  	"version_cta_button_url" varchar DEFAULT '/contact',
  	"version_meta_description" varchar,
  	"version_meta_image_id" integer,
  	"version__status" "enum__about_page_v_version_status" DEFAULT 'draft',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean,
  	"autosave" boolean
  );
  
  CREATE TABLE "resources_page" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"hero_heading" varchar DEFAULT 'Resources',
  	"hero_photo_id" integer,
  	"hymns_heading" varchar DEFAULT 'New Hymns',
  	"bulletins_heading" varchar DEFAULT 'Latest Bulletins',
  	"meta_description" varchar,
  	"meta_image_id" integer,
  	"_status" "enum_resources_page_status" DEFAULT 'draft',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  CREATE TABLE "_resources_page_v" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"version_hero_heading" varchar DEFAULT 'Resources',
  	"version_hero_photo_id" integer,
  	"version_hymns_heading" varchar DEFAULT 'New Hymns',
  	"version_bulletins_heading" varchar DEFAULT 'Latest Bulletins',
  	"version_meta_description" varchar,
  	"version_meta_image_id" integer,
  	"version__status" "enum__resources_page_v_version_status" DEFAULT 'draft',
  	"version_updated_at" timestamp(3) with time zone,
  	"version_created_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"updated_at" timestamp(3) with time zone DEFAULT now() NOT NULL,
  	"latest" boolean,
  	"autosave" boolean
  );
  
  ALTER TABLE "about_page_services_lines" ADD CONSTRAINT "about_page_services_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_page_services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_page_services" ADD CONSTRAINT "about_page_services_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_page_services" ADD CONSTRAINT "about_page_services_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_page_beliefs_articles" ADD CONSTRAINT "about_page_beliefs_articles_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."about_page"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "about_page" ADD CONSTRAINT "about_page_hero_photo_id_media_id_fk" FOREIGN KEY ("hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_page" ADD CONSTRAINT "about_page_beliefs_full_statement_id_media_id_fk" FOREIGN KEY ("beliefs_full_statement_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_page" ADD CONSTRAINT "about_page_constitution_file_id_media_id_fk" FOREIGN KEY ("constitution_file_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "about_page" ADD CONSTRAINT "about_page_meta_image_id_media_id_fk" FOREIGN KEY ("meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_page_v_version_services_lines" ADD CONSTRAINT "_about_page_v_version_services_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_page_v_version_services"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_page_v_version_services" ADD CONSTRAINT "_about_page_v_version_services_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_page_v_version_services" ADD CONSTRAINT "_about_page_v_version_services_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_page_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_page_v_version_beliefs_articles" ADD CONSTRAINT "_about_page_v_version_beliefs_articles_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_about_page_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_about_page_v" ADD CONSTRAINT "_about_page_v_version_hero_photo_id_media_id_fk" FOREIGN KEY ("version_hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_page_v" ADD CONSTRAINT "_about_page_v_version_beliefs_full_statement_id_media_id_fk" FOREIGN KEY ("version_beliefs_full_statement_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_page_v" ADD CONSTRAINT "_about_page_v_version_constitution_file_id_media_id_fk" FOREIGN KEY ("version_constitution_file_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_about_page_v" ADD CONSTRAINT "_about_page_v_version_meta_image_id_media_id_fk" FOREIGN KEY ("version_meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "resources_page" ADD CONSTRAINT "resources_page_hero_photo_id_media_id_fk" FOREIGN KEY ("hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "resources_page" ADD CONSTRAINT "resources_page_meta_image_id_media_id_fk" FOREIGN KEY ("meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_resources_page_v" ADD CONSTRAINT "_resources_page_v_version_hero_photo_id_media_id_fk" FOREIGN KEY ("version_hero_photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_resources_page_v" ADD CONSTRAINT "_resources_page_v_version_meta_image_id_media_id_fk" FOREIGN KEY ("version_meta_image_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  CREATE INDEX "about_page_services_lines_order_idx" ON "about_page_services_lines" USING btree ("_order");
  CREATE INDEX "about_page_services_lines_parent_id_idx" ON "about_page_services_lines" USING btree ("_parent_id");
  CREATE INDEX "about_page_services_order_idx" ON "about_page_services" USING btree ("_order");
  CREATE INDEX "about_page_services_parent_id_idx" ON "about_page_services" USING btree ("_parent_id");
  CREATE INDEX "about_page_services_photo_idx" ON "about_page_services" USING btree ("photo_id");
  CREATE INDEX "about_page_beliefs_articles_order_idx" ON "about_page_beliefs_articles" USING btree ("_order");
  CREATE INDEX "about_page_beliefs_articles_parent_id_idx" ON "about_page_beliefs_articles" USING btree ("_parent_id");
  CREATE INDEX "about_page_hero_hero_photo_idx" ON "about_page" USING btree ("hero_photo_id");
  CREATE INDEX "about_page_beliefs_beliefs_full_statement_idx" ON "about_page" USING btree ("beliefs_full_statement_id");
  CREATE INDEX "about_page_constitution_constitution_file_idx" ON "about_page" USING btree ("constitution_file_id");
  CREATE INDEX "about_page_meta_meta_image_idx" ON "about_page" USING btree ("meta_image_id");
  CREATE INDEX "about_page__status_idx" ON "about_page" USING btree ("_status");
  CREATE INDEX "_about_page_v_version_services_lines_order_idx" ON "_about_page_v_version_services_lines" USING btree ("_order");
  CREATE INDEX "_about_page_v_version_services_lines_parent_id_idx" ON "_about_page_v_version_services_lines" USING btree ("_parent_id");
  CREATE INDEX "_about_page_v_version_services_order_idx" ON "_about_page_v_version_services" USING btree ("_order");
  CREATE INDEX "_about_page_v_version_services_parent_id_idx" ON "_about_page_v_version_services" USING btree ("_parent_id");
  CREATE INDEX "_about_page_v_version_services_photo_idx" ON "_about_page_v_version_services" USING btree ("photo_id");
  CREATE INDEX "_about_page_v_version_beliefs_articles_order_idx" ON "_about_page_v_version_beliefs_articles" USING btree ("_order");
  CREATE INDEX "_about_page_v_version_beliefs_articles_parent_id_idx" ON "_about_page_v_version_beliefs_articles" USING btree ("_parent_id");
  CREATE INDEX "_about_page_v_version_hero_version_hero_photo_idx" ON "_about_page_v" USING btree ("version_hero_photo_id");
  CREATE INDEX "_about_page_v_version_beliefs_version_beliefs_full_state_idx" ON "_about_page_v" USING btree ("version_beliefs_full_statement_id");
  CREATE INDEX "_about_page_v_version_constitution_version_constitution__idx" ON "_about_page_v" USING btree ("version_constitution_file_id");
  CREATE INDEX "_about_page_v_version_meta_version_meta_image_idx" ON "_about_page_v" USING btree ("version_meta_image_id");
  CREATE INDEX "_about_page_v_version_version__status_idx" ON "_about_page_v" USING btree ("version__status");
  CREATE INDEX "_about_page_v_created_at_idx" ON "_about_page_v" USING btree ("created_at");
  CREATE INDEX "_about_page_v_updated_at_idx" ON "_about_page_v" USING btree ("updated_at");
  CREATE INDEX "_about_page_v_latest_idx" ON "_about_page_v" USING btree ("latest");
  CREATE INDEX "_about_page_v_autosave_idx" ON "_about_page_v" USING btree ("autosave");
  CREATE INDEX "resources_page_hero_hero_photo_idx" ON "resources_page" USING btree ("hero_photo_id");
  CREATE INDEX "resources_page_meta_meta_image_idx" ON "resources_page" USING btree ("meta_image_id");
  CREATE INDEX "resources_page__status_idx" ON "resources_page" USING btree ("_status");
  CREATE INDEX "_resources_page_v_version_hero_version_hero_photo_idx" ON "_resources_page_v" USING btree ("version_hero_photo_id");
  CREATE INDEX "_resources_page_v_version_meta_version_meta_image_idx" ON "_resources_page_v" USING btree ("version_meta_image_id");
  CREATE INDEX "_resources_page_v_version_version__status_idx" ON "_resources_page_v" USING btree ("version__status");
  CREATE INDEX "_resources_page_v_created_at_idx" ON "_resources_page_v" USING btree ("created_at");
  CREATE INDEX "_resources_page_v_updated_at_idx" ON "_resources_page_v" USING btree ("updated_at");
  CREATE INDEX "_resources_page_v_latest_idx" ON "_resources_page_v" USING btree ("latest");
  CREATE INDEX "_resources_page_v_autosave_idx" ON "_resources_page_v" USING btree ("autosave");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "about_page_services_lines" CASCADE;
  DROP TABLE "about_page_services" CASCADE;
  DROP TABLE "about_page_beliefs_articles" CASCADE;
  DROP TABLE "about_page" CASCADE;
  DROP TABLE "_about_page_v_version_services_lines" CASCADE;
  DROP TABLE "_about_page_v_version_services" CASCADE;
  DROP TABLE "_about_page_v_version_beliefs_articles" CASCADE;
  DROP TABLE "_about_page_v" CASCADE;
  DROP TABLE "resources_page" CASCADE;
  DROP TABLE "_resources_page_v" CASCADE;
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'posts', 'media', 'categories', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'bulletins', 'hymns', 'redirects', 'forms', 'form-submissions', 'payload-folders', 'home-page', 'header', 'footer', 'site-settings');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";
  DROP TYPE "public"."enum_about_page_status";
  DROP TYPE "public"."enum__about_page_v_version_status";
  DROP TYPE "public"."enum_resources_page_status";
  DROP TYPE "public"."enum__resources_page_v_version_status";`)
}
