/**
 * Saves everything the old Church Plant Media admin shows for every sermon and file as
 * cms-old-site.json, for `import-sermons.ts --old-site`. It only reads: it opens each sermon's and
 * file's edit page the way the browser would, and changes nothing.
 *
 * Sign in at https://cms.churchplantmedia.com/admin, open the browser's console (F12), paste this
 * file and press Enter. It takes a few minutes (about 2,100 pages, four at a time), logs its
 * progress, and then downloads cms-old-site.json. A page that fails to load stops it, so it can be
 * run again. An id the lists left out (withUnlisted) that the old admin answers with an error, as
 * it answers sermon 1 with a 500, is skipped with a warning instead, unless it says the browser is
 * signed out.
 */
;(async () => {
  const CONCURRENCY = 4
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html')
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  // Error answers that say the old admin is busy, which may pass, so they're always tried again
  const BUSY = new Set([408, 429, 502, 503, 504])
  // Error answers that say the browser isn't let in, as when it's signed out. Every page after
  // would answer the same, so they always stop the export.
  const SIGNED_OUT = new Set([401, 403])

  /**
   * A page of the old admin. A request that fails, or that the old admin answers with an error, is
   * tried again, up to four times in all, and then stops the export. With `unlisted`, an error
   * answer other than SIGNED_OUT's is returned instead, for the caller to skip: after the first
   * try, or after the last if the old admin was busy.
   */
  async function get(url, { unlisted = false } = {}) {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { credentials: 'same-origin' })
        if (res.ok) return res
        const skip =
          unlisted && !SIGNED_OUT.has(res.status) && (!BUSY.has(res.status) || attempt >= 4)
        if (skip) return res
        throw new Error(`${res.status} ${url}`)
      } catch (err) {
        if (attempt >= 4) throw err
        await sleep(2000 * attempt)
      }
    }
  }

  // Every input, select and textarea, as the page has it: selects with the chosen option's text
  const formOf = (doc) =>
    [...doc.querySelectorAll('input, textarea, select')]
      .filter((e) => e.name && e.name !== 'search_all' && !['submit', 'button'].includes(e.type))
      .map((e) => {
        if (e.tagName === 'SELECT') {
          const chosen = [...e.selectedOptions]
          return {
            name: e.name,
            value: chosen.map((o) => o.value).join('|'),
            label: chosen.map((o) => o.textContent.trim()).join('|'),
          }
        }
        if (e.type === 'checkbox' || e.type === 'radio') {
          return { name: e.name, value: e.value, checked: e.checked }
        }
        // A sermon's tags are hidden inputs holding ids, each beside a link with the tag's name
        const tag = e.name === 'tags[]' && e.ownerDocument.getElementById(`used-tag-${e.value}`)
        if (tag) return { name: e.name, value: e.value, label: tag.textContent.trim() }
        return { name: e.name, value: e.value }
      })

  // Labeled text that isn't a field, e.g. "Uploaded By: Stephen Miller"
  const infoOf = (doc) =>
    [...doc.querySelectorAll('strong')]
      .map((s) => (s.parentElement.textContent || '').trim().replace(/\s+/g, ' '))
      .filter((text) => text.length < 300 && !/Choose a/.test(text))

  /** Each row of a list (sermons or files): its id, columns and links */
  async function list(kind) {
    const rows = new Map()
    for (let page = 1; ; page++) {
      const res = await (await get(`/admin/${kind}/page?page=${page}`)).json()
      const doc = parse(res.table)
      const head = [...doc.querySelectorAll('thead th')].map((th) => th.textContent.trim())
      const found = [...doc.querySelectorAll('tbody tr[id]')]
      for (const row of found) {
        const id = row.id.replace(/^\D+-/, '')
        const cells = [...row.querySelectorAll('td')].map((td) =>
          td.textContent.trim().replace(/\s+/g, ' '),
        )
        const listed = Object.fromEntries(
          head
            .map((h, i) => [h || `col${i}`, cells[i]])
            .filter(([h]) => !/^(Actions|Delete Selected|col0)$/.test(h)),
        )
        const links = [...row.querySelectorAll('a[href]')]
          .map((a) => a.getAttribute('href'))
          .filter((href) => !/^#|\/delete\//.test(href))
        const status = row.querySelector('td.publish, td.draft')
        rows.set(id, { id, listed, statusClass: status ? status.className : null, links })
      }
      if (!found.length || !parse(res.pagination).querySelector(`a[href*="/page/${page + 1}?"]`)) {
        return [...rows.values()]
      }
    }
  }

  async function pages(kind, rows) {
    const out = {}
    let next = 0
    let done = 0
    await Promise.all(
      Array.from({ length: CONCURRENCY }, async () => {
        while (next < rows.length) {
          const row = rows[next++]
          const res = await get(`/admin/${kind}/edit/${row.id}`, { unlisted: row.unlisted })
          if (!res.ok) {
            // An id the lists left out that the old admin can't open: nothing of it to save
            const times = BUSY.has(res.status) ? ' four times' : ''
            console.warn(
              `${kind} ${row.id} isn't in the list and answered ${res.status}${times}: skipped`,
            )
            continue
          }
          const doc = parse(await res.text())
          const form = formOf(doc)
          if (!form.some((f) => f.name === 'id' && f.value === row.id)) {
            // Signed out partway, the old admin answers with its login page instead
            if (doc.querySelector('input[type=password]') || !row.unlisted) {
              throw new Error(
                `${kind} ${row.id} didn't open: signed out? Sign in and run it again.`,
              )
            }
            continue // An id the list skipped because nothing has it
          }
          out[row.id] = { list: row, form, info: infoOf(doc) }
          if (++done % 100 === 0) console.log(`${kind}: ${done} of ${rows.length}`)
        }
      }),
    )
    return out
  }

  /**
   * The lists page in date order, and the old admin's paging repeats some rows that share a date
   * and skips others, so every id up to a little past the highest listed is tried too
   */
  const withUnlisted = (rows) => {
    const listed = new Set(rows.map((row) => row.id))
    const highest = Math.max(0, ...rows.map((row) => Number(row.id)))
    const unlisted = []
    for (let id = 1; id <= highest + 25; id++) {
      if (!listed.has(String(id))) unlisted.push({ id: String(id), unlisted: true })
    }
    return [...rows, ...unlisted]
  }

  const started = new Date().toISOString()
  const sermonRows = withUnlisted(await list('sermons'))
  const fileRows = withUnlisted(await list('files'))
  console.log(`${sermonRows.length} sermons and ${fileRows.length} files to try`)
  const dump = {
    started,
    sermons: await pages('sermons', sermonRows),
    files: await pages('files', fileRows),
    finished: new Date().toISOString(),
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([JSON.stringify(dump)], { type: 'application/json' }))
  link.download = 'cms-old-site.json'
  link.click()
  console.log('Saved cms-old-site.json')
})()
