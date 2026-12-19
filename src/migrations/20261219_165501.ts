import { MigrateUpArgs, MigrateDownArgs, sql } from '@payloadcms/db-postgres'

export async function up({ db, payload, req }: MigrateUpArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "home_page" ALTER COLUMN "mission" DROP DEFAULT;
  ALTER TABLE "_home_page_v" ALTER COLUMN "version_mission" DROP DEFAULT;`)
}

export async function down({ db, payload, req }: MigrateDownArgs): Promise<void> {
  await db.execute(sql`
   ALTER TABLE "home_page" ALTER COLUMN "mission" SET DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.';
  ALTER TABLE "_home_page_v" ALTER COLUMN "version_mission" SET DEFAULT 'We exist to glorify God by worshipping his Son, Jesus Christ. To that end, we are a congregation of men and women who have believed in Jesus Christ and proclaim him to the world.';`)
}
