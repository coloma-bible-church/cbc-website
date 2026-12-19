// @vitest-environment node
import { readFileSync } from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import { describe, expect, it, vi } from 'vitest'

import { down, up } from '@/migrations/20261219_221957_retire_site_service_times'

const migrations = fileURLToPath(new URL('../../src/migrations/', import.meta.url))

type Snapshot = {
  tables: Record<string, { columns: Record<string, unknown> }>
  enums: Record<string, unknown>
}
const snapshot = (name: string) =>
  JSON.parse(readFileSync(path.join(migrations, `${name}.json`), 'utf8')) as Snapshot

/** The old service fields' table, enum and columns that a snapshot has */
const oldServiceFields = ({ tables, enums }: Snapshot) => [
  ...['about_page_services', '_about_page_v_version_services'].flatMap((table) =>
    ['service', 'name']
      .filter((column) => column in (tables[`public.${table}`]?.columns ?? {}))
      .map((column) => `${table}.${column}`),
  ),
  ...['public.site_settings_service_times'].filter((table) => table in tables),
  ...['public.enum_site_settings_service_times_day'].filter((type) => type in enums),
]

// Release 1 of 2: the build before this one still names them while a deploy runs, and after a
// rollback, so the next release drops them, in drop_leftover_columns (docs/OPERATIONS.md,
// "Changing the database's tables")
describe('the migration that takes the old service times out of the code', () => {
  it('takes them out of the snapshot the code is compared with', () => {
    expect(oldServiceFields(snapshot('20261219_204445_about_services_from_calendar'))).toEqual([
      'about_page_services.service',
      'about_page_services.name',
      '_about_page_v_version_services.service',
      '_about_page_v_version_services.name',
      'public.site_settings_service_times',
      'public.enum_site_settings_service_times_day',
    ])
    expect(oldServiceFields(snapshot('20261219_221957_retire_site_service_times'))).toEqual([])
  })

  it('leaves the database as it is, both ways', async () => {
    const execute = vi.fn()
    await up({ db: { execute } } as never)
    await down({ db: { execute } } as never)
    expect(execute).not.toHaveBeenCalled()
  })
})
