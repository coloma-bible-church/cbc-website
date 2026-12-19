import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import type { OldSiteExport } from '@/sermons/oldSite'

// scripts/export-old-site.js, as pasted into the old admin's console, run here against a made-up
// old admin. jsdom parses its pages, as the browser would.
const SCRIPT = readFileSync(path.resolve('scripts/export-old-site.js'), 'utf8')

type Answer = { status: number; body?: string }

// A list of sermons or files as the old admin pages it: one page, with these ids
const listPage = (ids: number[]) => ({
  status: 200,
  body: JSON.stringify({
    table: `<table><thead><tr><th></th><th>Title</th></tr></thead><tbody>${ids
      .map((id) => `<tr id="row-${id}"><td></td><td>Sermon ${id}</td></tr>`)
      .join('')}</tbody></table>`,
    pagination: '<nav></nav>',
  }),
})
// A sermon's edit page, and the page the old admin shows for an id that nothing has
const editPage = (id: number) => ({
  status: 200,
  body: `<form><input name="id" value="${id}"><input name="title" value="Sermon ${id}"></form>`,
})
const emptyPage = { status: 200, body: '<p>Nothing here</p>' }

/**
 * Runs the script against an old admin that answers each address as `answer` says (a function, so
 * an address can answer differently each time), and gives what it saved and every address asked
 * for, or the error it stopped with
 */
async function exportWith(answer: (url: string, attempt: number) => Answer | undefined) {
  const asked: string[] = []
  const fetch = async (url: string) => {
    asked.push(url)
    const { status, body = '' } = answer(url, asked.filter((u) => u === url).length) ?? emptyPage
    return {
      ok: status >= 200 && status < 300,
      status,
      json: async () => JSON.parse(body),
      text: async () => body,
    }
  }
  let saved = ''
  const scope = {
    fetch,
    // No waiting between tries
    setTimeout: (resolve: () => void) => queueMicrotask(resolve),
    console: { log: () => {}, warn: vi.fn() },
    Blob: class {
      constructor(parts: string[]) {
        saved = parts.join('')
      }
    },
    URL: { createObjectURL: () => 'blob:cms-old-site' },
    document: { createElement: () => ({ click: () => {} }) },
  }
  // The script is one expression that starts the export, which it returns here to wait for
  const run = new Function(
    ...Object.keys(scope),
    `return (${SCRIPT.replace('\n;(async', '\n(async')})`,
  )
  const error = await (run(...Object.values(scope)) as Promise<void>).then(
    () => undefined,
    (err: Error) => err,
  )
  return {
    dump: saved ? (JSON.parse(saved) as OldSiteExport) : undefined,
    error,
    asked: (url: string) => asked.filter((u) => u === url).length,
    warnings: scope.console.warn.mock.calls.map(([text]) => text as string),
  }
}

// Sermons 2 and 4 are listed; files none. Sermons 1 and 3 are among the ids the lists left out.
const oldAdmin =
  (pages: Record<string, (attempt: number) => Answer> = {}) =>
  (url: string, attempt: number): Answer | undefined => {
    if (url in pages) return pages[url](attempt)
    if (url.startsWith('/admin/sermons/page')) return listPage([2, 4])
    if (url.startsWith('/admin/files/page')) return listPage([])
    const id = Number(/\/admin\/sermons\/edit\/(\d+)$/.exec(url)?.[1])
    return id === 2 || id === 4 ? editPage(id) : undefined
  }

describe('the old site export', () => {
  it('saves the listed sermons and those the lists left out', async () => {
    const { dump, error } = await exportWith(
      oldAdmin({ '/admin/sermons/edit/3': () => editPage(3) }),
    )
    expect(error).toBeUndefined()
    expect(Object.keys(dump!.sermons)).toEqual(['2', '3', '4'])
    expect(dump!.sermons['3'].list).toMatchObject({ id: '3', unlisted: true })
    expect(dump!.sermons['2'].form).toContainEqual({ name: 'title', value: 'Sermon 2' })
  })

  it('skips an id the lists left out that the old admin answers with an error, after one try', async () => {
    const { dump, error, asked, warnings } = await exportWith(
      oldAdmin({
        '/admin/sermons/edit/1': () => ({ status: 500 }),
        '/admin/sermons/edit/3': () => ({ status: 404 }),
      }),
    )
    expect(error).toBeUndefined()
    expect(Object.keys(dump!.sermons)).toEqual(['2', '4'])
    expect(asked('/admin/sermons/edit/1')).toBe(1)
    expect(asked('/admin/sermons/edit/3')).toBe(1)
    expect(warnings).toEqual([
      "sermons 1 isn't in the list and answered 500: skipped",
      "sermons 3 isn't in the list and answered 404: skipped",
    ])
  })

  it('tries an id the lists left out again while the old admin is busy', async () => {
    const { dump, error, asked } = await exportWith(
      oldAdmin({
        '/admin/sermons/edit/3': (attempt) => (attempt < 3 ? { status: 503 } : editPage(3)),
      }),
    )
    expect(error).toBeUndefined()
    expect(asked('/admin/sermons/edit/3')).toBe(3)
    expect(Object.keys(dump!.sermons)).toEqual(['2', '3', '4'])
  })

  it('skips an id the lists left out that the old admin stays too busy for, after four tries', async () => {
    const { dump, error, asked, warnings } = await exportWith(
      oldAdmin({ '/admin/sermons/edit/3': () => ({ status: 502 }) }),
    )
    expect(error).toBeUndefined()
    expect(asked('/admin/sermons/edit/3')).toBe(4)
    expect(Object.keys(dump!.sermons)).toEqual(['2', '4'])
    expect(warnings).toEqual(["sermons 3 isn't in the list and answered 502 four times: skipped"])
  })

  it('stops when a listed sermon fails four times, rather than leave it out', async () => {
    const { dump, error, asked } = await exportWith(
      oldAdmin({ '/admin/sermons/edit/4': () => ({ status: 500 }) }),
    )
    expect(error?.message).toBe('500 /admin/sermons/edit/4')
    expect(asked('/admin/sermons/edit/4')).toBe(4)
    expect(dump).toBeUndefined()
  })

  it('stops when the browser is signed out, even at an id the lists left out', async () => {
    const signedOut = await exportWith(
      oldAdmin({ '/admin/sermons/edit/1': () => ({ status: 401 }) }),
    )
    expect(signedOut.error?.message).toBe('401 /admin/sermons/edit/1')
    expect(signedOut.asked('/admin/sermons/edit/1')).toBe(4)
    expect(signedOut.dump).toBeUndefined()
    const forbidden = await exportWith(
      oldAdmin({ '/admin/sermons/edit/3': () => ({ status: 403 }) }),
    )
    expect(forbidden.error?.message).toBe('403 /admin/sermons/edit/3')

    // Or answered with the sign-in page
    const signIn = { status: 200, body: '<form><input type="password" name="password"></form>' }
    const { error } = await exportWith(oldAdmin({ '/admin/sermons/edit/3': () => signIn }))
    expect(error?.message).toBe("sermons 3 didn't open: signed out? Sign in and run it again.")
  })
})
