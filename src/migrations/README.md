# Changing the database's tables

Every collection and global is a set of PostgreSQL tables. The site's come only from the migrations in this folder, which the site runs, in order, as it starts. A database on your own computer is different: Payload changes its tables to match the code, without migrations.

**Never run `migrate:fresh`, `migrate:reset`, `migrate:down` or `migrate:refresh` against the site's database.**

When a change adds, removes or changes a field or a collection, in the same pull request:

1. Make the change, then its migration. Any `postgres://` address will do for `DATABASE_URL`: it compares the code with the newest `.json` here, and connects to nothing.
   ```bash
   DATABASE_URL=postgres://placeholder.invalid/x pnpm payload migrate:create <short-name>
   pnpm exec prettier --write src/migrations
   ```
   If it asks whether something new is something old renamed, choose the first answer, create, unless it truly is.
2. Read the SQL in the new file's `up`. It will run on the live database.
3. **It may only add.** It runs while the live site still runs the build before it, and a rollback doesn't undo it. To remove or rename a field, or change its type:
   - First deploy code without the field, and take the `DROP` out of that migration. A field that's only hidden still counts as used.
   - Drop the column in a later pull request, written by hand, since the newest `.json` no longer has it, as `20261219_232234_drop_leftover_columns` was.
4. A new required field needs a `defaultValue`, or the migration fails on tables that have rows. So does a new unique one.
5. Put a new table in one of the lists in [`scripts/staging-sanitize.sql`](../../scripts/staging-sanitize.sql): emptied, if it holds what a visitor or an account typed about a person, or else kept.
6. Try it on real data: `gh workflow run "Deploy to staging" -f ref=<branch> -f refresh_data=true`. Refreshing again undoes it.

Never change a migration that has been deployed; write another. A migration's own test goes once it has run on the live site. **Tests on PostgreSQL** fails while the code and this folder disagree. To run those tests yourself, set `TEST_DATABASE_URL=postgres://postgres:dev@127.0.0.1:5432/postgres` and start the server in the main [README](../../README.md).
