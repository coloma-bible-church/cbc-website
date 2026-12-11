import * as migration_20261102_023535_initial from './20261102_023535_initial'
import * as migration_20261102_122035_users_name_required from './20261102_122035_users_name_required'
import * as migration_20261211_123626_site_settings from './20261211_123626_site_settings'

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
    up: migration_20261211_123626_site_settings.up,
    down: migration_20261211_123626_site_settings.down,
    name: '20261211_123626_site_settings',
  },
]
