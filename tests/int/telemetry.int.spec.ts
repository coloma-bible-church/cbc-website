// @vitest-environment node
// The site tells outsiders nothing it needn't: no usage statistics to Payload's makers on start,
// and no editor's email hash to gravatar.com
import { describe, expect, it } from 'vitest'

describe('Payload', () => {
  it('sends no usage statistics', async () => {
    // Building the config connects to nothing, so it needs no database
    const config = await (await import('@/payload.config')).default
    expect(config.telemetry).toBe(false)
  })

  it('asks Gravatar for no one’s picture', async () => {
    const config = await (await import('@/payload.config')).default
    expect(config.admin.avatar).toBe('default')
  })
})
