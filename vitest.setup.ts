// Any setup scripts you might need go here

// Load .env files
import 'dotenv/config'

// Pages in the tests give Media's files the site's own addresses, whatever a developer's .env says,
// unless a test sets MEDIA_PUBLIC_URL itself (src/media/publicUrl.ts)
delete process.env.MEDIA_PUBLIC_URL
