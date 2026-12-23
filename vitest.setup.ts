// Any setup scripts you might need go here

// Load .env files
import 'dotenv/config'

// Whatever a developer's .env says, the tests never reach the site's storage, calendar or GroupMe
// group, and pages give Media's files the site's own addresses. A test that needs one of these
// settings sets it itself.
for (const name of Object.keys(process.env)) {
  if (/^(AZURE|GOOGLE)_/.test(name)) delete process.env[name]
}
delete process.env.GROUPME_BOT_ID
delete process.env.SITE_ENVIRONMENT
delete process.env.MEDIA_PUBLIC_URL
