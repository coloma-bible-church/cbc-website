// An editor's browser cleaning up a recording with the real FFmpeg, as soon as its file is chosen,
// or once an older one has a new trim. These tests need a computer with FFmpeg (or FFMPEG_PATH), which
// makes the recordings and is the website's own when it takes over. GitHub skips them: run them after
// changing src/sermons/sound.
import { type APIResponse, type BrowserContext, expect, type Page, test } from '@playwright/test'
import { randomUUID } from 'crypto'
import { statSync } from 'fs'

import type { SermonAudio } from '../../src/payload-types'
import { runFfmpeg } from '../../src/sermons/sound/ffmpeg'

const RECORDINGS = '/admin/collections/sermon-audio'

test.describe('Cleaning up a recording in the browser', () => {
  test.skip(Boolean(process.env.CI), 'They need FFmpeg, and take minutes')
  test.describe.configure({ mode: 'serial', timeout: 300_000 })

  /** The test's own requests. Payload takes a signed-in one only from the site itself. */
  let headers: { Origin: string }
  let context: BrowserContext
  let page: Page
  /** What this browser's requests for its copies to be used were answered */
  let used: Promise<unknown>[] = []
  /** The recordings to delete afterward */
  const made: number[] = []

  test.beforeAll(async ({ browser }) => {
    const baseURL = test.info().project.use.baseURL!
    headers = { Origin: baseURL }
    context = await browser.newContext({ baseURL })
    context.on('response', (res) => {
      if (res.url().endsWith('/clean-up/finish')) used.push(res.json().catch(() => undefined))
    })
    page = await context.newPage()
    // The scratch database has no accounts yet. The first is an admin's, and is signed in.
    const user = { email: 'e2e-admin@example.test', name: 'E2E Tester', password: randomUUID() }
    await json(await context.request.post('/api/users/first-register', { data: user, headers }))
  })
  test.beforeEach(() => {
    used = []
  })
  test.afterAll(async () => {
    for (const id of made) await context.request.delete(`/api/sermon-audio/${id}`, { headers })
    await context?.close()
  })

  /** A minute of something like speech, with a hiss under it, unlike any other */
  async function record(name: string): Promise<string> {
    const file = test.info().outputPath(name)
    const tone = 200 + Math.random() * 200
    const speech = `0.03*sin(2*PI*${tone}*t)*gt(mod(t,2),0.5)`
    const source = `aevalsrc='${speech}+0.002*(random(0)*2-1)':s=44100:d=60`
    const args = ['-hide_banner', '-nostdin', '-y', '-f', 'lavfi', '-i', source]
    await runFfmpeg([...args, '-ac', '1', '-c:a', 'libmp3lame', '-b:a', '96k', file])
    return file
  }

  const json = async <T>(res: APIResponse) => {
    expect(res.ok(), `${res.url()} answered ${res.status()}`).toBe(true)
    return (await res.json()) as T
  }
  const recording = async (id: number) =>
    json<SermonAudio>(await context.request.get(`/api/sermon-audio/${id}?depth=0`, { headers }))
  const newest = async () => {
    const url = '/api/sermon-audio?depth=0&limit=1&sort=-id'
    const res = await context.request.get(url, { headers })
    return (await json<{ docs: SermonAudio[] }>(res)).docs[0]
  }
  /** The recording once its newest copy is in use */
  async function cleaned(id: number): Promise<SermonAudio> {
    await expect
      .poll(async () => (await recording(id)).cleaning?.due, { timeout: 180_000 })
      .toBe(false)
    const doc = await recording(id)
    expect(doc.cleaned?.file).toMatch(/^cleaned\//)
    // On this computer, since `next start` serves only the files there were when it was built
    expect(statSync(`public/sermon-audio/${doc.cleaned!.file}`).size).toBe(doc.cleaned!.filesize)
    return doc
  }

  const status = (on: Page) => on.locator('.sound-panel__status')
  async function choose(on: Page, file: string) {
    await on.goto(`${RECORDINGS}/create`)
    await expect(status(on)).toContainText('After you save, the website makes')
    await on.setInputFiles('input[type=file]', file)
    await expect(status(on)).toContainText('This device has started')
  }
  async function saveNew(on: Page): Promise<number> {
    await on.click('#action-save')
    await on.waitForURL(/sermon-audio\/\d+/)
    const id = Number(new URL(on.url()).pathname.split('/').pop())
    made.push(id)
    return id
  }

  /** Has the copy start there, saves, and returns the save */
  async function trim(on: Page, id: number, startAt: string) {
    const start = on.getByLabel('Start at', { exact: true })
    await start.fill(startAt)
    await start.blur()
    const saving = on.waitForRequest(
      (req) => req.method() === 'PATCH' && req.url().includes(`/sermon-audio/${id}`),
    )
    await on.click('#action-save')
    return saving
  }

  test('from a sermon’s drawer to the browser’s copy in use', async () => {
    const file = await record('drawer.mp3')
    await page.goto('/admin/collections/sermons/create')
    await page.locator('.upload__createNewToggler').first().click()
    const drawer = page.locator('.doc-drawer')
    await drawer.locator('input[type=file]').setInputFiles(file)
    await expect(status(page)).toContainText('This device has started')
    await drawer.locator('#action-save').click()
    // The drawer closes, and the panel with it
    await expect(status(page)).toHaveCount(0)

    const { id, filesize } = await newest()
    made.push(id)
    expect(filesize).toBe(statSync(file).size)
    const doc = await cleaned(id)
    expect(await Promise.all(used)).toEqual([{ used: true }])
    expect(doc.cleaned).toMatchObject({ duration: 60, noiseReduced: true })
    expect(Math.abs(doc.cleaned!.loudnessAfter! - -19)).toBeLessThan(1.5)
    expect(doc.cleaning?.waveform?.length).toBeGreaterThan(500)
  })

  test('with the page closed midway, to the website’s copy in use', async () => {
    const tab = await context.newPage()
    // It gets no further than sending its copy
    await tab.route('**/clean-up/copy**', () => {})
    await choose(tab, await record('closed.mp3'))
    const id = await saveNew(tab)
    await expect(status(tab)).toContainText('Being cleaned up on this device')
    expect((await recording(id)).cleaning).toMatchObject({ tries: 0 })
    await tab.close()

    // At once, rather than a minute after the browser's last word
    await expect
      .poll(async () => (await recording(id)).cleaning?.tries, {
        intervals: [200],
        timeout: 20_000,
      })
      .toBe(1)
    await cleaned(id)
    expect(used).toEqual([])
  })

  test('replacing a file, then trimming it, on the same page', async () => {
    await choose(page, await record('first.mp3'))
    const id = await saveNew(page)
    const first = await cleaned(id)

    const second = await record('second.mp3')
    await page.goto(`${RECORDINGS}/${id}`)
    await page.locator('.file-details__remove').click()
    await page.setInputFiles('input[type=file]', second)
    await expect(status(page)).toContainText('This device has started')
    await page.click('#action-save')
    await expect.poll(async () => (await recording(id)).filename).not.toBe(first.filename)
    const replaced = await cleaned(id)
    await expect(status(page)).toContainText('Made louder', { timeout: 20_000 })

    // The trim, and not the file again
    expect((await trim(page, id, '0:05')).postDataBuffer()!.length).toBeLessThan(20_000)
    await expect(status(page)).toContainText('Being cleaned up on this device')
    const trimmed = await cleaned(id)
    expect(trimmed).toMatchObject({ filename: replaced.filename, sound: { startAt: 5 } })
    expect(trimmed.cleaned).toMatchObject({ duration: 55 })
    // All three in this browser
    expect(await Promise.all(used)).toEqual([{ used: true }, { used: true }, { used: true }])
    await expect(status(page)).toContainText('Starts at 0:05.', { timeout: 20_000 })
    // “This document was recently updated by another user”
    await expect(page.locator('#document-stale-data')).toBeHidden()
  })

  test('trimming an older recording, whose file the page downloads once', async () => {
    await choose(page, await record('older.mp3'))
    const id = await saveNew(page)
    const { url } = await cleaned(id)

    // A page that never had the file, or anything else of the last one's
    const tab = await context.newPage()
    const downloads: string[] = []
    tab.on('request', (req) => {
      if (req.resourceType() === 'fetch' && req.url().endsWith(url!)) downloads.push(req.url())
    })
    await tab.goto(`${RECORDINGS}/${id}`)
    await expect(status(tab)).toContainText('Made louder')
    for (const [startAt, duration] of [
      ['0:05', 55],
      ['0:12', 48],
    ] as const) {
      await trim(tab, id, startAt)
      await expect(status(tab)).toContainText('Being cleaned up on this device')
      expect((await cleaned(id)).cleaned).toMatchObject({ duration })
      await expect(status(tab)).toContainText(`Starts at ${startAt}.`, { timeout: 20_000 })
    }
    expect(downloads).toHaveLength(1)
    // The new recording, and both of its trims, all in the browser
    expect(await Promise.all(used)).toEqual([{ used: true }, { used: true }, { used: true }])
    await tab.close()
  })
})
