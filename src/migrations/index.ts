import * as migration_20261101_223603_initial from './20261101_223603_initial'

export const migrations = [
  {
    up: migration_20261101_223603_initial.up,
    down: migration_20261101_223603_initial.down,
    name: '20261101_223603_initial',
  },
]
