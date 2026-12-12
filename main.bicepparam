using './main.bicep'

// Where the site was made
param location = 'centralus'

// Supplied by the GitHub Actions workflow from repository secrets/variables
param payloadSecret = readEnvironmentVariable('PAYLOAD_SECRET')
param previewSecret = readEnvironmentVariable('PREVIEW_SECRET')
param cronSecret = readEnvironmentVariable('CRON_SECRET')
// Empty until the church makes its GroupMe bot, which leaves posting to GroupMe switched off
param groupmeBotId = readEnvironmentVariable('GROUPME_BOT_ID', '')
param siteUrl = readEnvironmentVariable('SITE_URL', '')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
// The POSTGRES_ADMIN_PASSWORD secret
param postgresAdminPassword = readEnvironmentVariable('POSTGRES_ADMIN_PASSWORD')
