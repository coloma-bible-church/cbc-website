// What GitHub Actions needs before it can deploy main.bicep: the resource groups, and the identities it
// signs in as. A subscription Owner applies this once with scripts/setup-azure.sh; it's safe to apply
// again. The identities live in a resource group of their own, so they can't change their own access.
//
// Two identities, both trusted for workflow runs on main: the deploy identity manages the site's
// resource group, and the restore drill's (.github/workflows/restore-drill.yml) manages only a
// disposable one, so a drill can't touch the site. protect.bicep lets the drill read the backups.
targetScope = 'subscription'

// This subscription can't create a regular Cosmos DB account in eastus or northcentralus
param location string = 'centralus'
param appResourceGroup string = 'rg-cbc-website'
param identityResourceGroup string = 'rg-cbc-website-identity'
param drillResourceGroup string = 'rg-cbc-website-drill'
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

// Empty between drills
resource drillRg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: drillResourceGroup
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

module drillIdentity 'deploy-identity.bicep' = {
  scope: identityRg
  name: 'drill-identity'
  params: {
    location: location
    name: 'id-cbc-website-drill'
    githubSubject: githubSubject
  }
}

module drillAccess 'deploy-access.bicep' = {
  scope: drillRg
  name: 'drill-access'
  params: {
    principalId: drillIdentity.outputs.principalId
  }
}

output clientId string = identity.outputs.clientId
output principalId string = identity.outputs.principalId
output drillClientId string = drillIdentity.outputs.clientId
output tenantId string = tenant().tenantId
output subscriptionId string = subscription().subscriptionId
