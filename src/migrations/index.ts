import * as migration_20261102_023535_initial from './20261102_023535_initial'
import * as migration_20261102_122035_users_name_required from './20261102_122035_users_name_required'
import * as migration_20261211_122634_unique_ids from './20261211_122634_unique_ids'
import * as migration_20261212_003914_site_settings from './20261212_003914_site_settings'
import * as migration_20261212_040253_bulletins from './20261212_040253_bulletins'

export const migrations = [
  {
    up: migration_20261102_023535_initial.up,
    down: migration_20261102_023535_initial.down,
    name: '20261102_023535_initial',
  },
  {
    up: migration_20261102_122035_users_name_required.up,
    down: migration_20261102_122035_users_name_required.down,
    name: '20261102_122035_users_name_required',
  },
  {
    up: migration_20261211_122634_unique_ids.up,
    down: migration_20261211_122634_unique_ids.down,
    name: '20261211_122634_unique_ids',
  },
  {
    up: migration_20261212_003914_site_settings.up,
    down: migration_20261212_003914_site_settings.down,
    name: '20261212_003914_site_settings',
  },
  {
    up: migration_20261212_040253_bulletins.up,
    down: migration_20261212_040253_bulletins.down,
    name: '20261212_040253_bulletins',
  },
]
