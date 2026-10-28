// What needs an Owner once main.bicep has created the site: delete locks on what the repository can't
// rebuild (the database and the storage accounts), the subscription's service health alert, and the
// restore drill's read access to the backups. scripts/setup-azure.sh applies it. Remove a lock only to
// delete that resource on purpose.
@minLength(5)
@maxLength(13)
param unique string = uniqueString(resourceGroup().id)
param identityResourceGroup string = 'rg-cbc-website-identity'
@description('The region as service health names it')
param regionName string = 'Central US'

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

// Azure outages, planned maintenance and advisories for this subscription's region. The deploy
// identity can't watch the whole subscription, so this is here rather than in main.bicep.
resource alertEmails 'Microsoft.Insights/actionGroups@2023-01-01' existing = {
  name: 'ag-cbc-website'
}

resource serviceHealthAlert 'Microsoft.Insights/activityLogAlerts@2020-10-01' = {
  name: 'alert-service-health'
  location: 'global'
  properties: {
    description: 'Azure outages, planned maintenance, health advisories and security advisories affecting ${regionName} or global services'
    enabled: true
    scopes: [
      subscription().id
    ]
    condition: {
      allOf: [
        {
          field: 'category'
          equals: 'ServiceHealth'
        }
        {
          field: 'properties.impactedServices[*].ImpactedRegions[*].RegionName'
          containsAny: [
            regionName
            'Global'
          ]
        }
      ]
    }
    actions: {
      actionGroups: [
        {
          actionGroupId: alertEmails.id
        }
      ]
    }
  }
}

// The restore drill restores the newest dump and copies of the media and recordings
resource drillIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  scope: resourceGroup(identityResourceGroup)
  name: 'id-cbc-website-drill'
}

var blobDataReader = subscriptionResourceId(
  'Microsoft.Authorization/roleDefinitions',
  '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1'
)

resource drillReadsBackups 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: backups
  name: guid(backups.id, drillIdentity.id, blobDataReader)
  properties: {
    roleDefinitionId: blobDataReader
    principalId: drillIdentity.properties.principalId
    principalType: 'ServicePrincipal'
  }
}
