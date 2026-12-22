import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'

import { createDedupeFetch } from 'next/dist/server/lib/dedupe-fetch'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { audioDurationFromUrl } from '@/sermons/audioDuration'

let server: Server | undefined

afterEach(() => {
  vi.unstubAllGlobals()
  server?.closeAllConnections()
  server?.close()
})

describe('reading a recording’s length', () => {
  it('doesn’t wait for the rest of a file it has stopped reading', async () => {
    // Enough to see that it isn't audio, and then nothing more, with the file not finished
    server = createServer((_, res) => {
      res.setHeader('Content-Length', 50_000_000)
      res.write(Buffer.alloc(200_000, 'not audio '))
    })
    await new Promise<void>((resolve) => server!.listen(0, resolve))
    // As Next.js wraps it on the server
    vi.stubGlobal('fetch', createDedupeFetch(fetch))

    const url = `http://localhost:${(server.address() as AddressInfo).port}/sermon.mp3`
    const answer = await Promise.race([
      audioDurationFromUrl(url, 'application/octet-stream', 50_000_000),
      new Promise((resolve) => setTimeout(resolve, 3000, 'still waiting')),
    ])
    expect(answer).toBeUndefined()
  })
})
