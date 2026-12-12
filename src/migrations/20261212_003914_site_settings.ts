import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   CREATE TYPE "public"."enum_site_settings_service_times_day" AS ENUM('sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday');
  ALTER TYPE "public"."enum_activity_item_type" ADD VALUE 'site-settings';
  CREATE TABLE "site_settings_service_times" (
  	"_order" integer NOT NULL,
  	"_parent_id" integer NOT NULL,
  	"id" varchar PRIMARY KEY NOT NULL,
  	"name" varchar NOT NULL,
  	"day" "enum_site_settings_service_times_day" DEFAULT 'sunday' NOT NULL,
  	"time" varchar NOT NULL
  );
  
  CREATE TABLE "site_settings" (
  	"id" serial PRIMARY KEY NOT NULL,
  	"address_street" varchar DEFAULT '211 Wilson St' NOT NULL,
  	"address_city" varchar DEFAULT 'Coloma' NOT NULL,
  	"address_state" varchar DEFAULT 'MI' NOT NULL,
  	"address_zip" varchar DEFAULT '49038' NOT NULL,
  	"phone" varchar DEFAULT '(269) 468-3411',
  	"email" varchar DEFAULT 'info@colomabible.org',
  	"updated_at" timestamp(3) with time zone,
  	"created_at" timestamp(3) with time zone
  );
  
  ALTER TABLE "site_settings_service_times" ADD CONSTRAINT "site_settings_service_times_parent_id_fk" FOREIGN KEY ("_parent_id") REFERENCES "public"."site_settings"("id") ON DELETE cascade ON UPDATE no action;
  CREATE INDEX "site_settings_service_times_order_idx" ON "site_settings_service_times" USING btree ("_order");
  CREATE INDEX "site_settings_service_times_parent_id_idx" ON "site_settings_service_times" USING btree ("_parent_id");`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   DROP TABLE "site_settings_service_times" CASCADE;
  DROP TABLE "site_settings" CASCADE;
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE text;
  DROP TYPE "public"."enum_activity_item_type";
  CREATE TYPE "public"."enum_activity_item_type" AS ENUM('pages', 'posts', 'media', 'categories', 'users', 'sermons', 'speakers', 'series', 'sermon-audio', 'groupme-posts', 'redirects', 'forms', 'form-submissions', 'payload-folders', 'header', 'footer');
  ALTER TABLE "activity" ALTER COLUMN "item_type" SET DATA TYPE "public"."enum_activity_item_type" USING "item_type"::"public"."enum_activity_item_type";
  DROP TYPE "public"."enum_site_settings_service_times_day";`)
}
