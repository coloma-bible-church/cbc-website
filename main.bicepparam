using './main.bicep'

// This subscription can't create a regular Cosmos DB account in eastus or northcentralus
param location = 'centralus'

// Supplied by the GitHub Actions workflow from repository secrets/variables
param payloadSecret = readEnvironmentVariable('PAYLOAD_SECRET')
param previewSecret = readEnvironmentVariable('PREVIEW_SECRET')
param cronSecret = readEnvironmentVariable('CRON_SECRET')
param siteUrl = readEnvironmentVariable('SITE_URL', '')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
param resendApiKey = readEnvironmentVariable('RESEND_API_KEY', '')
