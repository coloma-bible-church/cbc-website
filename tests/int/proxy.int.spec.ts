// @vitest-environment node
import { AsyncLocalStorage } from 'async_hooks'
import { describe, expect, it } from 'vitest'

import { clientAddress, config, createRateLimiter, proxy } from '@/proxy'

const post = (path: string, headers: Record<string, string> = {}) =>
  new Request(`http://localhost:3000${path}`, { method: 'POST', headers })

describe('proxy rate limiting', () => {
  it('answers 429 once a client has used up its attempts, in Payload’s error format', async () => {
    const from = { 'x-forwarded-for': '203.0.113.10:51234' }
    for (let i = 0; i < 10; i++) {
      expect(proxy(post('/api/users/login', from))).toBeUndefined()
    }
    const blocked = proxy(post('/api/users/login', from))
    expect(blocked?.status).toBe(429)
    expect(Number(blocked?.headers.get('retry-after'))).toBeGreaterThan(14 * 60)
    expect((await blocked?.json()).errors[0].message).toMatch(/Too many attempts.*15 minutes/)

    // Other clients, and other paths for the same client, have their own counts
    expect(proxy(post('/api/users/login', { 'x-forwarded-for': '203.0.113.11:1' }))).toBeUndefined()
    expect(proxy(post('/api/users/reset-password', from))).toBeUndefined()
  })

  it('limits every path Payload treats as the same endpoint', () => {
    const from = { 'x-forwarded-for': '203.0.113.20:1' }
    const variants = [
      '/api/users/forgot-password',
      '/api/users/FORGOT-PASSWORD',
      '/api/users/Forgot-Password/',
    ]
    for (let i = 0; i < 5; i++) {
      expect(proxy(post(variants[i % variants.length], from))).toBeUndefined()
    }
    expect(proxy(post('/api/users/Forgot-Password', from))?.status).toBe(429)

    // Payload decodes the path before routing it, so encoded letters reach the same endpoint
    const other = { 'x-forwarded-for': '203.0.113.21:1' }
    for (let i = 0; i < 10; i++) expect(proxy(post('/api/users/login', other))).toBeUndefined()
    for (const encoded of ['/api/users/%6Cogin', '/api/users/%4C%4FGIN/', '/api%2Fusers/login']) {
      expect(proxy(post(encoded, other))?.status, encoded).toBe(429)
    }
    const forms = { 'x-forwarded-for': '203.0.113.22:1' }
    for (let i = 0; i < 10; i++) {
      expect(proxy(post('/api/form%2Dsubmissions', forms))).toBeUndefined()
    }
    expect(proxy(post('/api/form-submissions', forms))?.status).toBe(429)
    // A malformed escape is left for Payload to reject
    expect(proxy(post('/api/users/%E0%A4%A', other))).toBeUndefined()
  })

  it('limits form submissions, unlock and reset-password too', () => {
    const from = { 'x-forwarded-for': '198.51.100.1:1' }
    for (const path of [
      '/api/form-submissions',
      '/api/users/unlock',
      '/api/users/reset-password',
    ]) {
      for (let i = 0; i < 10; i++) expect(proxy(post(path, from))).toBeUndefined()
      expect(proxy(post(path, from))?.status).toBe(429)
    }
  })

  it('limits the Contact page’s messages to 5, sending a browser without JavaScript back to the page', async () => {
    const from = { 'x-forwarded-for': '198.51.100.40:1' }
    const json = { ...from, accept: 'application/json' }
    for (let i = 0; i < 5; i++) {
      expect(proxy(post(i % 2 ? '/api/contact' : '/api/Contact/', json))).toBeUndefined()
    }
    // The form's JavaScript gets the usual 429, and says to wait
    const blocked = proxy(post('/api/contact', json))
    expect(blocked?.status).toBe(429)
    expect(Number(blocked?.headers.get('retry-after'))).toBeGreaterThan(14 * 60)

    // A plain form post goes back to the page, which says why
    const plain = proxy(post('/api/contact', { ...from, accept: 'text/html,*/*' }))
    expect(plain?.status).toBe(303)
    expect(plain?.headers.get('location')).toBe(
      'http://localhost:3000/contact?error=busy#send-a-message',
    )

    // Another address still gets through
    expect(proxy(post('/api/contact', { 'x-forwarded-for': '198.51.100.41:1' }))).toBeUndefined()
  })

  it('leaves other methods and paths alone', () => {
    const from = { 'x-forwarded-for': '203.0.113.30:1' }
    for (let i = 0; i < 20; i++) {
      expect(proxy(post('/api/users/me', from))).toBeUndefined()
      expect(proxy(post('/api/users/logout', from))).toBeUndefined()
      expect(
        proxy(
          new Request('http://localhost:3000/api/users/login', { method: 'GET', headers: from }),
        ),
      ).toBeUndefined()
    }
  })

  it('runs on the API and the admin only, so pages stay static', async () => {
    // Next's matcher helper expects the AsyncLocalStorage global its server sets up
    ;(globalThis as { AsyncLocalStorage?: unknown }).AsyncLocalStorage ??= AsyncLocalStorage
    const { unstable_doesMiddlewareMatch: matches } =
      await import('next/experimental/testing/server')
    for (const url of [
      '/api/users/login',
      '/api/users/LOGIN',
      '/api/form-submissions',
      '/api/contact',
      '/api/pages',
      '/api/payload-jobs/run',
      '/admin',
      '/admin/collections/sermons',
    ]) {
      expect(matches({ config, url }), url).toBe(true)
    }
    for (const url of ['/', '/about', '/sermons', '/search', '/podcast.xml', '/next/preview']) {
      expect(matches({ config, url }), url).toBe(false)
    }
  })
})

describe('clientAddress', () => {
  const address = (headers: Record<string, string>) => clientAddress(new Headers(headers))

  it('trusts only the last X-Forwarded-For entry, which App Service adds', () => {
    expect(address({ 'x-forwarded-for': '203.0.113.5:51234' })).toBe('203.0.113.5')
    expect(address({ 'x-forwarded-for': '1.1.1.1, 2.2.2.2, 203.0.113.5:51234' })).toBe(
      '203.0.113.5',
    )
    expect(address({ 'x-forwarded-for': '::ffff:203.0.113.5' })).toBe('203.0.113.5')
  })

  it('falls back to X-Client-IP, then to one shared key', () => {
    expect(address({ 'x-client-ip': '203.0.113.6' })).toBe('203.0.113.6')
    expect(address({})).toBe('unknown')
  })

  it('counts an IPv6 client by its /64', () => {
    expect(address({ 'x-forwarded-for': '[2001:db8:1:2:3:4:5:6]:51234' })).toBe('2001:db8:1:2::/64')
    expect(address({ 'x-forwarded-for': '[2001:DB8:1:2::99]:1' })).toBe('2001:db8:1:2::/64')
    expect(address({ 'x-forwarded-for': '2001:db8::1' })).toBe('2001:db8:0:0::/64')
  })
})

describe('createRateLimiter', () => {
  it('starts a new window once the old one ends', () => {
    const limiter = createRateLimiter()
    const start = Date.now()
    expect(limiter.hit('a', 1, start)).toBe(0)
    expect(limiter.hit('a', 1, start + 60_000)).toBe(14 * 60)
    expect(limiter.hit('a', 1, start + 15 * 60_000)).toBe(0)
  })

  it('keeps memory bounded, dropping expired and then the oldest keys', () => {
    const limiter = createRateLimiter(100)
    const start = Date.now()
    for (let i = 0; i < 1000; i++) limiter.hit(`client ${i}`, 5, start + i)
    expect(limiter.size).toBe(100)

    // The newest client is still counted
    for (let i = 0; i < 4; i++) limiter.hit('client 999', 5, start + 1000)
    expect(limiter.hit('client 999', 5, start + 1000)).toBeGreaterThan(0)

    // Once their windows end, old keys go as new ones come
    limiter.hit('late', 5, start + 30 * 60_000)
    expect(limiter.size).toBe(1)
  })
})
