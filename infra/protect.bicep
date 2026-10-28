// Delete locks on what the repository can't rebuild: the database and the storage accounts. Adding a
// lock needs Owner rights, which the deploy identity doesn't have, so scripts/setup-azure.sh applies
// this after main.bicep has created them. Remove a lock only to delete that resource on purpose.
@minLength(5)
@maxLength(13)
param unique string = uniqueString(resourceGroup().id)

resource dbAccount 'Microsoft.DocumentDB/databaseAccounts@2026-03-15' existing = {
  name: 'db-account-${unique}'
}

resource media 'Microsoft.Storage/storageAccounts@2025-06-01' existing = {
  name: 'st${unique}'
}

resource audio 'Microsoft.Storage/storageAccounts@2025-06-01' existing = {
  name: 'staud${unique}'
}

resource backups 'Microsoft.Storage/storageAccounts@2025-06-01' existing = {
  name: 'stbak${unique}'
}

resource dbLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: dbAccount
  name: 'cosmos-no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'All website content. Remove only to delete the database on purpose.'
  }
}

resource mediaLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: media
  name: 'media-no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'Media uploads.'
  }
}

resource audioLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: audio
  name: 'audio-no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'Sermon audio. Remove only to delete the account on purpose.'
  }
}

resource backupsLock 'Microsoft.Authorization/locks@2020-05-01' = {
  scope: backups
  name: 'backups-no-delete'
  properties: {
    level: 'CanNotDelete'
    notes: 'Database dumps, media copy and logs.'
  }
}
