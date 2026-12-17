// What the staging site (docs/OPERATIONS.md, "Staging") needs before the "Deploy to staging" workflow can build
// it: its resource group, the identity its deploys sign in as, and access for the identity that refreshes its
// data. A subscription Owner applies this once with scripts/setup-staging.sh; it's safe to apply again. Of the
// live site's resources it touches only the backup account, with one read-only role.
//
// Two identities, each with only its part:
//   - id-cbc-website-staging, made here, deploys: it's trusted only for workflow jobs in the GitHub environment
//     "staging", which only main may use, and it manages the staging resource group and nothing else. The
//     deploy's preflight runs the branch being tried out on a runner signed in as it (in a container that can't
//     reach the sign-in, as in deploy.yml); even so, nothing of the live site's is within its reach.
//   - id-cbc-website-drill, the restore drill's (bootstrap.bicep), refreshes the data: it already reads the
//     backups' dumps, media and recordings (protect.bicep), and gets the staging resource group and the backups'
//     voice-models container here. It's trusted for workflow runs on main outside any environment, which the
//     staging workflow uses only in a job that runs none of the branch's code.
targetScope = 'subscription'

// Where the site was made
param location string = 'centralus'
param appResourceGroup string = 'rg-cbc-website'
param identityResourceGroup string = 'rg-cbc-website-identity'
param stagingResourceGroup string = 'rg-cbc-website-staging'
@description('The subject of GitHub\'s OIDC token for jobs in the staging environment, e.g. repo:owner@ownerId/repo@repoId:environment:staging')
param githubSubject string

resource stagingRg 'Microsoft.Resources/resourceGroups@2024-03-01' = {
  name: stagingResourceGroup
  location: location
}

// Made by bootstrap.bicep, with the drill's identity in it
resource identityRg 'Microsoft.Resources/resourceGroups@2024-03-01' existing = {
  name: identityResourceGroup
}

module identity 'deploy-identity.bicep' = {
  scope: identityRg
  name: 'staging-identity'
  params: {
    location: location
    name: 'id-cbc-website-staging'
    credentialName: 'github-staging'
    githubSubject: githubSubject
  }
}

module access 'deploy-access.bicep' = {
  scope: stagingRg
  name: 'staging-access'
  params: {
    principalId: identity.outputs.principalId
  }
}

resource drillIdentity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' existing = {
  scope: identityRg
  name: 'id-cbc-website-drill'
}

// Replacing the staging site's database and copying files into its storage accounts
module refreshAccess 'deploy-access.bicep' = {
  scope: stagingRg
  name: 'staging-refresh-access'
  params: {
    principalId: drillIdentity.properties.principalId
  }
}

module refreshReadsVoiceModels 'staging-backups.bicep' = {
  scope: resourceGroup(appResourceGroup)
  name: 'staging-refresh-backups'
  params: {
    principalId: drillIdentity.properties.principalId
  }
}

output clientId string = identity.outputs.clientId
