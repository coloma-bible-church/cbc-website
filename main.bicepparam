using './main.bicep'

// This subscription can't create a regular Cosmos DB account in eastus or northcentralus
param location = 'centralus'

// Supplied by the GitHub Actions workflow from repository secrets/variables
param payloadSecret = readEnvironmentVariable('PAYLOAD_SECRET')
param previewSecret = readEnvironmentVariable('PREVIEW_SECRET')
param cronSecret = readEnvironmentVariable('CRON_SECRET')
// Empty until the church makes its GroupMe bot, which leaves posting to GroupMe switched off
param groupmeBotId = readEnvironmentVariable('GROUPME_BOT_ID', '')
param siteUrl = readEnvironmentVariable('SITE_URL', '')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
// The COSMOS_FREE_TIER variable, set to false only when this subscription's free tier is taken
param cosmosFreeTier = readEnvironmentVariable('COSMOS_FREE_TIER', '') != 'false'
// The POSTGRES_ADMIN_PASSWORD secret. Until it's set there's no PostgreSQL server.
param postgresAdminPassword = readEnvironmentVariable('POSTGRES_ADMIN_PASSWORD', '')
// The DATABASE variable, cosmos or postgres: which database the site uses. Unset means cosmos.
var databaseVariable = readEnvironmentVariable('DATABASE', '')
param database = empty(databaseVariable) ? 'cosmos' : databaseVariable
