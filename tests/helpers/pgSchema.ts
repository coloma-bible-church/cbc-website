import { sql, type MigrateUpArgs } from '@payloadcms/db-postgres'

/**
 * Every column, index, constraint and enum in a PostgreSQL database, each with its definition, for
 * a migration's tests to compare before and after
 */
export async function pgSchema(db: MigrateUpArgs['db']): Promise<Record<string, string>> {
  const found = await db.execute(sql`
    SELECT 'column ' || table_name || '.' || column_name AS "name",
      concat_ws(' ', udt_name, CASE WHEN is_nullable = 'NO' THEN 'NOT NULL' END,
        'DEFAULT ' || column_default) AS "definition"
    FROM information_schema.columns WHERE table_schema = 'public'
    UNION ALL
    SELECT 'index ' || indexname, indexdef FROM pg_indexes WHERE schemaname = 'public'
    UNION ALL
    SELECT 'constraint ' || conrelid::regclass::text || '.' || conname, pg_get_constraintdef(oid)
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace
    UNION ALL
    SELECT 'enum ' || typname,
      (SELECT string_agg(enumlabel, ', ' ORDER BY enumsortorder) FROM pg_enum WHERE enumtypid = pg_type.oid)
    FROM pg_type WHERE typnamespace = 'public'::regnamespace AND typtype = 'e'`)
  return Object.fromEntries(
    found.rows.map(({ name, definition }) => [String(name), String(definition)]),
  )
}

/** The tables in a schema from pgSchema, sorted */
export const tablesOf = (schema: Record<string, string>): string[] =>
  [
    ...new Set(
      Object.keys(schema)
        .filter((key) => key.startsWith('column '))
        .map((key) => key.slice('column '.length).split('.')[0]),
    ),
  ].sort()
