// What GitHub Actions needs before it can deploy main.bicep: the resource groups, and the identity it
// signs in as. A subscription Owner applies this once with scripts/setup-azure.sh; it's safe to apply
// again. The identity lives in a resource group of its own, so it can't change its own access.
targetScope = 'subscription'

// This subscription can't create a regular Cosmos DB account in eastus or northcentralus
param location string = 'centralus'
param appResourceGroup string = 'rg-cbc-website'
param identityResourceGroup string = 'rg-cbc-website-identity'
@description('The subject of GitHub\'s OIDC token for pushes to main, e.g. repo:owner@ownerId/repo@repoId:ref:refs/heads/main')
param githubSubject string
@description('False when the identity already has Contributor on the app resource group, which can\'t be granted twice')
param grantContributor bool = true

resource appRg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: appResourceGroup
  location: location
}

resource identityRg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: identityResourceGroup
  location: location
}

module identity 'deploy-identity.bicep' = {
  scope: identityRg
  name: 'deploy-identity'
  params: {
    location: location
    githubSubject: githubSubject
  }
}

module access 'deploy-access.bicep' = if (grantContributor) {
  scope: appRg
  name: 'deploy-access'
  params: {
    principalId: identity.outputs.principalId
  }
}

output clientId string = identity.outputs.clientId
output principalId string = identity.outputs.principalId
output tenantId string = tenant().tenantId
output subscriptionId string = subscription().subscriptionId
