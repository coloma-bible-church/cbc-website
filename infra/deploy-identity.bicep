// An identity GitHub Actions signs in as, trusted only for the workflow runs githubSubject names: runs on main
// (see bootstrap.bicep), or jobs in the staging environment (staging.bicep)
param location string = resourceGroup().location
param name string = 'id-cbc-website-github'
param credentialName string = 'github-main'
param githubSubject string

resource identity 'Microsoft.ManagedIdentity/userAssignedIdentities@2023-01-31' = {
  name: name
  location: location
  resource github 'federatedIdentityCredentials' = {
    name: credentialName
    properties: {
      issuer: 'https://token.actions.githubusercontent.com'
      subject: githubSubject
      audiences: ['api://AzureADTokenExchange']
    }
  }
}

output principalId string = identity.properties.principalId
output clientId string = identity.properties.clientId
