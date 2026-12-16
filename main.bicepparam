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
// Google, from the GOOGLE_* repository variables, and the Doc's id from a secret (docs/OPERATIONS.md,
// Google). Empty leaves Google switched off.
param googleAudience = readEnvironmentVariable('GOOGLE_AUDIENCE', '')
param googleWorkloadProvider = readEnvironmentVariable('GOOGLE_WORKLOAD_PROVIDER', '')
param googleServiceAccount = readEnvironmentVariable('GOOGLE_SERVICE_ACCOUNT', '')
param googleBulletinDoc = readEnvironmentVariable('GOOGLE_BULLETIN_DOC', '')
param googleCalendarId = readEnvironmentVariable('GOOGLE_CALENDAR_ID', '')
param alertEmail = readEnvironmentVariable('ALERT_EMAIL')
// The jobs timer's state now, which the deploy keeps (scripts/jobs-timer-state.sh)
param jobsTimerState = readEnvironmentVariable('JOBS_TIMER_STATE', 'Enabled')
// The POSTGRES_ADMIN_PASSWORD secret
param postgresAdminPassword = readEnvironmentVariable('POSTGRES_ADMIN_PASSWORD')
