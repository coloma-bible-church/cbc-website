import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

/**
 * Pages' new sections get their tables, and the Header's and Footer's links to a page become
 * addresses. Only adds: the build before still runs while this does (in the deploy's preflight),
 * and is what a failed deploy goes back to, so nothing it reads is removed. The template's tables
 * and columns, which this build no longer uses, go in a later migration, drop_template_tables,
 * once this build is live (docs/OPERATIONS.md, "Changing the database's tables").
 */
export async function up({ db }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
  -- A Header or Footer link to a published page becomes the page's address, as the site showed it
  -- ('/' for the home page). Both builds read it as an address.
  UPDATE "header_nav_items" AS "item"
  SET "link_type" = 'custom',
    "link_url" = CASE WHEN "page"."slug" = 'home' THEN '/' ELSE '/' || "page"."slug" END
  FROM "header_rels" AS "rel" JOIN "pages" AS "page" ON "page"."id" = "rel"."pages_id"
  WHERE "item"."link_type" = 'reference' AND "page"."_status" = 'published'
    AND "page"."slug" IS NOT NULL AND "page"."slug" <> ''
    AND "rel"."parent_id" = "item"."_parent_id"
    AND "rel"."path" = 'navItems.' || ("item"."_order" - 1) || '.link.reference';
  UPDATE "footer_nav_items" AS "item"
  SET "link_type" = 'custom',
    "link_url" = CASE WHEN "page"."slug" = 'home' THEN '/' ELSE '/' || "page"."slug" END
  FROM "footer_rels" AS "rel" JOIN "pages" AS "page" ON "page"."id" = "rel"."pages_id"
  WHERE "item"."link_type" = 'reference' AND "page"."_status" = 'published'
    AND "page"."slug" IS NOT NULL AND "page"."slug" <> ''
    AND "rel"."parent_id" = "item"."_parent_id"
    AND "rel"."path" = 'navItems.' || ("item"."_order" - 1) || '.link.reference';

  -- Any other link to a page or post (a draft, a deleted page, or a post) has no address for this
  -- build, which leaves it out, as the site already left out a link to a draft. It loses the address
  -- it may have kept from before it was a link to a page, which only this build would show; the
  -- build before still reads it as a link to its page or post. drop_template_tables removes it.
  UPDATE "header_nav_items" SET "link_url" = NULL WHERE "link_type" = 'reference';
  UPDATE "footer_nav_items" SET "link_url" = NULL WHERE "link_type" = 'reference';

  -- This build saves links without a type, so the column's default is what the build before reads:
  -- an address
  ALTER TABLE "header_nav_items" ALTER COLUMN "link_type" SET DEFAULT 'custom';
  ALTER TABLE "footer_nav_items" ALTER COLUMN "link_type" SET DEFAULT 'custom';
  `)

  // As Payload generated it, but only what it adds: Pages' sections' tables
  await db.execute(sql`
   CREATE TYPE "public"."enum_pages_blocks_page_heading_size" AS ENUM('short', 'tall');
  CREATE TYPE "public"."enum_pages_blocks_band_color" AS ENUM('navy', 'accent', 'off-white');
  CREATE TYPE "public"."enum_pages_blocks_photo_and_text_photo_side" AS ENUM('left', 'right');
  CREATE TYPE "public"."enum__pages_v_blocks_page_heading_size" AS ENUM('short', 'tall');
  CREATE TYPE "public"."enum__pages_v_blocks_band_color" AS ENUM('navy', 'accent', 'off-white');
  CREATE TYPE "public"."enum__pages_v_blocks_photo_and_text_photo_side" AS ENUM('left', 'right');
  CREATE TABLE "pages_blocks_page_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"intro" varchar,
  	"photo_id" integer,
  	"size" "enum_pages_blocks_page_heading_size" DEFAULT 'short',
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_band" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"color" "enum_pages_blocks_band_color" DEFAULT 'navy',
  	"label" varchar,
  	"heading" varchar,
  	"text" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_photo_and_text_buttons" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"label" varchar,
  	"url" varchar
  );
  
  CREATE TABLE "pages_blocks_photo_and_text" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"photo_id" integer,
  	"photo_side" "enum_pages_blocks_photo_and_text_photo_side" DEFAULT 'left',
  	"heading" varchar,
  	"text" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_photo_rows_rows_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" varchar
  );
  
  CREATE TABLE "pages_blocks_photo_rows_rows" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"detail" varchar,
  	"photo_id" integer
  );
  
  CREATE TABLE "pages_blocks_photo_rows" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_questions_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" varchar NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"title" varchar,
  	"text" varchar
  );
  
  CREATE TABLE "pages_blocks_questions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_invitation" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"button_label" varchar,
  	"button_url" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "pages_blocks_text" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"text" jsonb,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_page_heading" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"intro" varchar,
  	"photo_id" integer,
  	"size" "enum__pages_v_blocks_page_heading_size" DEFAULT 'short',
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_band" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"color" "enum__pages_v_blocks_band_color" DEFAULT 'navy',
  	"label" varchar,
  	"heading" varchar,
  	"text" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_photo_and_text_buttons" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"label" varchar,
  	"url" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_photo_and_text" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"photo_id" integer,
  	"photo_side" "enum__pages_v_blocks_photo_and_text_photo_side" DEFAULT 'left',
  	"heading" varchar,
  	"text" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_photo_rows_rows_lines" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_photo_rows_rows" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"detail" varchar,
  	"photo_id" integer,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_photo_rows" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_questions_items" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"title" varchar,
  	"text" varchar,
  	"_uuid" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_questions" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_invitation" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"heading" varchar,
  	"button_label" varchar,
  	"button_url" varchar,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  
  CREATE TABLE "_pages_v_blocks_text" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"_path" text NOT NULL,
  	"id" serial PRIMARY KEY NOT NULL,
  	"text" jsonb,
  	"_uuid" varchar,
  	"block_name" varchar
  );
  ALTER TABLE "pages_blocks_page_heading" ADD CONSTRAINT "pages_blocks_page_heading_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pages_blocks_page_heading" ADD CONSTRAINT "pages_blocks_page_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_band" ADD CONSTRAINT "pages_blocks_band_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_and_text_buttons" ADD CONSTRAINT "pages_blocks_photo_and_text_buttons_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_photo_and_text"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_and_text" ADD CONSTRAINT "pages_blocks_photo_and_text_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_and_text" ADD CONSTRAINT "pages_blocks_photo_and_text_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_rows_rows_lines" ADD CONSTRAINT "pages_blocks_photo_rows_rows_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_photo_rows_rows"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_rows_rows" ADD CONSTRAINT "pages_blocks_photo_rows_rows_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_rows_rows" ADD CONSTRAINT "pages_blocks_photo_rows_rows_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_photo_rows"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_photo_rows" ADD CONSTRAINT "pages_blocks_photo_rows_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_questions_items" ADD CONSTRAINT "pages_blocks_questions_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages_blocks_questions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_questions" ADD CONSTRAINT "pages_blocks_questions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_invitation" ADD CONSTRAINT "pages_blocks_invitation_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "pages_blocks_text" ADD CONSTRAINT "pages_blocks_text_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."pages"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_page_heading" ADD CONSTRAINT "_pages_v_blocks_page_heading_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_page_heading" ADD CONSTRAINT "_pages_v_blocks_page_heading_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_band" ADD CONSTRAINT "_pages_v_blocks_band_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_and_text_buttons" ADD CONSTRAINT "_pages_v_blocks_photo_and_text_buttons_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v_blocks_photo_and_text"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_and_text" ADD CONSTRAINT "_pages_v_blocks_photo_and_text_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_and_text" ADD CONSTRAINT "_pages_v_blocks_photo_and_text_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_rows_rows_lines" ADD CONSTRAINT "_pages_v_blocks_photo_rows_rows_lines_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v_blocks_photo_rows_rows"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_rows_rows" ADD CONSTRAINT "_pages_v_blocks_photo_rows_rows_photo_id_media_id_fk" FOREIGN KEY ("photo_id") REFERENCES "public"."media"("id") ON DELETE set null ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_rows_rows" ADD CONSTRAINT "_pages_v_blocks_photo_rows_rows_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v_blocks_photo_rows"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_photo_rows" ADD CONSTRAINT "_pages_v_blocks_photo_rows_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_questions_items" ADD CONSTRAINT "_pages_v_blocks_questions_items_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v_blocks_questions"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_questions" ADD CONSTRAINT "_pages_v_blocks_questions_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_invitation" ADD CONSTRAINT "_pages_v_blocks_invitation_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  ALTER TABLE "_pages_v_blocks_text" ADD CONSTRAINT "_pages_v_blocks_text_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."_pages_v"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "pages_blocks_page_heading_order_idx" ON "pages_blocks_page_heading" USING btree ("_order");
  CREATE INDEX "pages_blocks_page_heading_parent_id_idx" ON "pages_blocks_page_heading" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_page_heading_path_idx" ON "pages_blocks_page_heading" USING btree ("_path");
  CREATE INDEX "pages_blocks_page_heading_photo_idx" ON "pages_blocks_page_heading" USING btree ("photo_id");
  CREATE INDEX "pages_blocks_band_order_idx" ON "pages_blocks_band" USING btree ("_order");
  CREATE INDEX "pages_blocks_band_parent_id_idx" ON "pages_blocks_band" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_band_path_idx" ON "pages_blocks_band" USING btree ("_path");
  CREATE INDEX "pages_blocks_photo_and_text_buttons_order_idx" ON "pages_blocks_photo_and_text_buttons" USING btree ("_order");
  CREATE INDEX "pages_blocks_photo_and_text_buttons_parent_id_idx" ON "pages_blocks_photo_and_text_buttons" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_photo_and_text_order_idx" ON "pages_blocks_photo_and_text" USING btree ("_order");
  CREATE INDEX "pages_blocks_photo_and_text_parent_id_idx" ON "pages_blocks_photo_and_text" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_photo_and_text_path_idx" ON "pages_blocks_photo_and_text" USING btree ("_path");
  CREATE INDEX "pages_blocks_photo_and_text_photo_idx" ON "pages_blocks_photo_and_text" USING btree ("photo_id");
  CREATE INDEX "pages_blocks_photo_rows_rows_lines_order_idx" ON "pages_blocks_photo_rows_rows_lines" USING btree ("_order");
  CREATE INDEX "pages_blocks_photo_rows_rows_lines_parent_id_idx" ON "pages_blocks_photo_rows_rows_lines" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_photo_rows_rows_order_idx" ON "pages_blocks_photo_rows_rows" USING btree ("_order");
  CREATE INDEX "pages_blocks_photo_rows_rows_parent_id_idx" ON "pages_blocks_photo_rows_rows" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_photo_rows_rows_photo_idx" ON "pages_blocks_photo_rows_rows" USING btree ("photo_id");
  CREATE INDEX "pages_blocks_photo_rows_order_idx" ON "pages_blocks_photo_rows" USING btree ("_order");
  CREATE INDEX "pages_blocks_photo_rows_parent_id_idx" ON "pages_blocks_photo_rows" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_photo_rows_path_idx" ON "pages_blocks_photo_rows" USING btree ("_path");
  CREATE INDEX "pages_blocks_questions_items_order_idx" ON "pages_blocks_questions_items" USING btree ("_order");
  CREATE INDEX "pages_blocks_questions_items_parent_id_idx" ON "pages_blocks_questions_items" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_questions_order_idx" ON "pages_blocks_questions" USING btree ("_order");
  CREATE INDEX "pages_blocks_questions_parent_id_idx" ON "pages_blocks_questions" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_questions_path_idx" ON "pages_blocks_questions" USING btree ("_path");
  CREATE INDEX "pages_blocks_invitation_order_idx" ON "pages_blocks_invitation" USING btree ("_order");
  CREATE INDEX "pages_blocks_invitation_parent_id_idx" ON "pages_blocks_invitation" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_invitation_path_idx" ON "pages_blocks_invitation" USING btree ("_path");
  CREATE INDEX "pages_blocks_text_order_idx" ON "pages_blocks_text" USING btree ("_order");
  CREATE INDEX "pages_blocks_text_parent_id_idx" ON "pages_blocks_text" USING btree ("_parent_id");
  CREATE INDEX "pages_blocks_text_path_idx" ON "pages_blocks_text" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_page_heading_order_idx" ON "_pages_v_blocks_page_heading" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_page_heading_parent_id_idx" ON "_pages_v_blocks_page_heading" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_page_heading_path_idx" ON "_pages_v_blocks_page_heading" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_page_heading_photo_idx" ON "_pages_v_blocks_page_heading" USING btree ("photo_id");
  CREATE INDEX "_pages_v_blocks_band_order_idx" ON "_pages_v_blocks_band" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_band_parent_id_idx" ON "_pages_v_blocks_band" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_band_path_idx" ON "_pages_v_blocks_band" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_photo_and_text_buttons_order_idx" ON "_pages_v_blocks_photo_and_text_buttons" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_photo_and_text_buttons_parent_id_idx" ON "_pages_v_blocks_photo_and_text_buttons" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_photo_and_text_order_idx" ON "_pages_v_blocks_photo_and_text" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_photo_and_text_parent_id_idx" ON "_pages_v_blocks_photo_and_text" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_photo_and_text_path_idx" ON "_pages_v_blocks_photo_and_text" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_photo_and_text_photo_idx" ON "_pages_v_blocks_photo_and_text" USING btree ("photo_id");
  CREATE INDEX "_pages_v_blocks_photo_rows_rows_lines_order_idx" ON "_pages_v_blocks_photo_rows_rows_lines" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_photo_rows_rows_lines_parent_id_idx" ON "_pages_v_blocks_photo_rows_rows_lines" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_photo_rows_rows_order_idx" ON "_pages_v_blocks_photo_rows_rows" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_photo_rows_rows_parent_id_idx" ON "_pages_v_blocks_photo_rows_rows" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_photo_rows_rows_photo_idx" ON "_pages_v_blocks_photo_rows_rows" USING btree ("photo_id");
  CREATE INDEX "_pages_v_blocks_photo_rows_order_idx" ON "_pages_v_blocks_photo_rows" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_photo_rows_parent_id_idx" ON "_pages_v_blocks_photo_rows" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_photo_rows_path_idx" ON "_pages_v_blocks_photo_rows" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_questions_items_order_idx" ON "_pages_v_blocks_questions_items" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_questions_items_parent_id_idx" ON "_pages_v_blocks_questions_items" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_questions_order_idx" ON "_pages_v_blocks_questions" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_questions_parent_id_idx" ON "_pages_v_blocks_questions" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_questions_path_idx" ON "_pages_v_blocks_questions" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_invitation_order_idx" ON "_pages_v_blocks_invitation" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_invitation_parent_id_idx" ON "_pages_v_blocks_invitation" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_invitation_path_idx" ON "_pages_v_blocks_invitation" USING btree ("_path");
  CREATE INDEX "_pages_v_blocks_text_order_idx" ON "_pages_v_blocks_text" USING btree ("_order");
  CREATE INDEX "_pages_v_blocks_text_parent_id_idx" ON "_pages_v_blocks_text" USING btree ("_parent_id");
  CREATE INDEX "_pages_v_blocks_text_path_idx" ON "_pages_v_blocks_text" USING btree ("_path");`)
}

/**
 * Takes Pages' sections' tables away again, with whatever is in them: it doesn't bring back data.
 * The Header's and Footer's links to a page stay addresses, which the build before reads as well,
 * and a link to a draft or a post doesn't get back an address it had kept.
 */
export async function down({ db }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
  ALTER TABLE "header_nav_items" ALTER COLUMN "link_type" SET DEFAULT 'reference';
  ALTER TABLE "footer_nav_items" ALTER COLUMN "link_type" SET DEFAULT 'reference';
  ALTER TABLE "pages_blocks_page_heading" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_band" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_photo_and_text_buttons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_photo_and_text" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_photo_rows_rows_lines" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_photo_rows_rows" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_photo_rows" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_questions_items" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_questions" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_invitation" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "pages_blocks_text" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_page_heading" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_band" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_photo_and_text_buttons" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_photo_and_text" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_photo_rows_rows_lines" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_photo_rows_rows" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_photo_rows" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_questions_items" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_questions" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_invitation" DISABLE ROW LEVEL SECURITY;
  ALTER TABLE "_pages_v_blocks_text" DISABLE ROW LEVEL SECURITY;
  DROP TABLE "pages_blocks_page_heading" CASCADE;
  DROP TABLE "pages_blocks_band" CASCADE;
  DROP TABLE "pages_blocks_photo_and_text_buttons" CASCADE;
  DROP TABLE "pages_blocks_photo_and_text" CASCADE;
  DROP TABLE "pages_blocks_photo_rows_rows_lines" CASCADE;
  DROP TABLE "pages_blocks_photo_rows_rows" CASCADE;
  DROP TABLE "pages_blocks_photo_rows" CASCADE;
  DROP TABLE "pages_blocks_questions_items" CASCADE;
  DROP TABLE "pages_blocks_questions" CASCADE;
  DROP TABLE "pages_blocks_invitation" CASCADE;
  DROP TABLE "pages_blocks_text" CASCADE;
  DROP TABLE "_pages_v_blocks_page_heading" CASCADE;
  DROP TABLE "_pages_v_blocks_band" CASCADE;
  DROP TABLE "_pages_v_blocks_photo_and_text_buttons" CASCADE;
  DROP TABLE "_pages_v_blocks_photo_and_text" CASCADE;
  DROP TABLE "_pages_v_blocks_photo_rows_rows_lines" CASCADE;
  DROP TABLE "_pages_v_blocks_photo_rows_rows" CASCADE;
  DROP TABLE "_pages_v_blocks_photo_rows" CASCADE;
  DROP TABLE "_pages_v_blocks_questions_items" CASCADE;
  DROP TABLE "_pages_v_blocks_questions" CASCADE;
  DROP TABLE "_pages_v_blocks_invitation" CASCADE;
  DROP TABLE "_pages_v_blocks_text" CASCADE;
  DROP TYPE "public"."enum_pages_blocks_page_heading_size";
  DROP TYPE "public"."enum_pages_blocks_band_color";
  DROP TYPE "public"."enum_pages_blocks_photo_and_text_photo_side";
  DROP TYPE "public"."enum__pages_v_blocks_page_heading_size";
  DROP TYPE "public"."enum__pages_v_blocks_band_color";
  DROP TYPE "public"."enum__pages_v_blocks_photo_and_text_photo_side";`)
}
