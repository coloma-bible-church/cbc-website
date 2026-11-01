-- Empties the site's PostgreSQL database: drops every table, with its rows, and every enum type that Payload's
-- migrations made, so a dump can be restored into it, or the move from Cosmos DB can start again. It leaves the
-- database itself, its schema and who may use them, which the server's admin can't always make again.
--
-- It deletes everything in the database, so first be sure which database it is. To restore one that has content
-- (docs/OPERATIONS.md, "Restoring"), stop the web app first. The "Move database" workflow runs it, when asked to
-- start over, only while the site still uses Cosmos DB.
--
--   psql "<the database's URL>" -v ON_ERROR_STOP=1 -f scripts/empty-postgres.sql
do $$
declare
  item record;
begin
  for item in
    select tablename from pg_tables where schemaname = 'public' and tableowner = current_user
  loop
    execute format('drop table if exists public.%I cascade', item.tablename);
  end loop;
  for item in
    select t.typname from pg_type t join pg_namespace n on n.oid = t.typnamespace
    where n.nspname = 'public' and t.typtype = 'e' and pg_get_userbyid(t.typowner) = current_user
  loop
    execute format('drop type if exists public.%I cascade', item.typname);
  end loop;
end
$$;
