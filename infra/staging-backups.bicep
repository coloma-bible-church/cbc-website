// Lets the identity that refreshes the staging site's data read the speaker model in the backup account's
// voice-models container: that container only, read-only, beside the dumps, media and recordings it already
// reads (protect.bicep). The staging site needs the model to suggest speakers, and its own copy of it. Applied by
// infra/staging.bicep, in the live site's resource group, where the backup account is.
@minLength(5)
@maxLength(13)
param unique string = uniqueString(resourceGroup().id)
param principalId string

resource backups 'Microsoft.Storage/storageAccounts@2025-06-01' existing = {
  name: 'stbak${unique}'
}

resource backupBlobs 'Microsoft.Storage/storageAccounts/blobServices@2025-06-01' existing = {
  parent: backups
  name: 'default'
  resource voiceModels 'containers' existing = {
    name: 'voice-models'
  }
}

var blobDataReader = subscriptionResourceId(
  'Microsoft.Authorization/roleDefinitions',
  '2a2b9908-6ea1-4ae2-8e65-a410df84e7d1'
)

resource readsVoiceModels 'Microsoft.Authorization/roleAssignments@2022-04-01' = {
  scope: backupBlobs::voiceModels
  name: guid(backupBlobs::voiceModels.id, principalId, blobDataReader)
  properties: {
    roleDefinitionId: blobDataReader
    principalId: principalId
    principalType: 'ServicePrincipal'
  }
}
