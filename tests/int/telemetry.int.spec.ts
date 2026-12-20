// @vitest-environment node
// The site tells Payload's makers nothing about itself: no usage statistics on start
import { describe, expect, it, vi } from 'vitest'

// Building the whole config can take a while when other test files run beside this one
vi.setConfig({ testTimeout: 60_000 })

describe('Payload', () => {
  it('sends no usage statistics', async () => {
    // Building the config connects to nothing, so it needs no database
    const config = await (await import('@/payload.config')).default
    expect(config.telemetry).toBe(false)
  })
})
