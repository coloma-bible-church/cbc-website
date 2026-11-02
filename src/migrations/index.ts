import * as migration_20261102_023535_initial from './20261102_023535_initial'

export const migrations = [
  {
    up: migration_20261102_023535_initial.up,
    down: migration_20261102_023535_initial.down,
    name: '20261102_023535_initial',
  },
]
