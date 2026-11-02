import * as migration_20261102_001330_initial from './20261102_001330_initial'

export const migrations = [
  {
    up: migration_20261102_001330_initial.up,
    down: migration_20261102_001330_initial.down,
    name: '20261102_001330_initial',
  },
]
