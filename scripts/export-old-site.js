/**
 * Saves everything the old Church Plant Media admin shows for every sermon and file as
 * cms-old-site.json, for `import-sermons.ts --old-site`. It only reads: it opens each sermon's and
 * file's edit page the way the browser would, and changes nothing.
 *
 * Sign in at https://cms.churchplantmedia.com/admin, open the browser's console (F12), paste this
 * file and press Enter. It takes a few minutes (about 2,100 pages, four at a time), logs its
 * progress, and then downloads cms-old-site.json.
 */
;(async () => {
  const CONCURRENCY = 4
  const parse = (html) => new DOMParser().parseFromString(html, 'text/html')
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  async function get(url) {
    for (let attempt = 1; ; attempt++) {
      try {
        const res = await fetch(url, { credentials: 'same-origin' })
        if (!res.ok) throw new Error(`${res.status} ${url}`)
        return res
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
        return { name: e.name, value: e.value }
      })

  // Labelled text that isn't a field, e.g. "Uploaded By: Stephen Miller"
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
          const doc = parse(await (await get(`/admin/${kind}/edit/${row.id}`)).text())
          // Signed out partway, the old admin answers with its login page instead
          const form = formOf(doc)
          if (!form.some((f) => f.name === 'id' && f.value === row.id)) {
            throw new Error(`${kind} ${row.id} didn't open: signed out? Sign in and run it again.`)
          }
          out[row.id] = { list: row, form, info: infoOf(doc) }
          if (++done % 100 === 0) console.log(`${kind}: ${done} of ${rows.length}`)
        }
      }),
    )
    return out
  }

  const started = new Date().toISOString()
  const sermonRows = await list('sermons')
  const fileRows = await list('files')
  console.log(`${sermonRows.length} sermons and ${fileRows.length} files`)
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
