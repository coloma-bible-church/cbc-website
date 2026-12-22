// The site in a real browser, for what only one can show: errors in the console, photos that
// don't load, pages that scroll sideways, the phone menu. What the pages say is tests/int's job.
import { expect, test as base, type Page } from '@playwright/test'

// Nothing from outside this computer: the maps and anything else get an empty answer
const test = base.extend<{ outside: string[] }>({
  outside: [
    async ({ context }, use) => {
      const asked: string[] = []
      await context.route(
        (url) => url.hostname !== 'localhost',
        (route) => {
          asked.push(route.request().url())
          return route.fulfill({ contentType: 'text/html', body: '' })
        },
      )
      await use(asked)
    },
    { auto: true },
  ],
})

/** Goes to a page and waits until it has settled and React has started on it */
async function visit(page: Page, path: string) {
  const response = await page.goto(path, { waitUntil: 'networkidle' })
  // The header marks itself once its script runs (src/Header/Component.client.tsx)
  await expect(page.locator('header.site-header'), `${path} didn't start`).toHaveAttribute(
    'data-animate',
    'true',
  )
  return response
}

/** The pictures a page shows that haven't loaded, by their addresses */
const unloadedPhotos = (page: Page) =>
  page.evaluate(() =>
    [...document.images]
      .filter((img) => img.getClientRects().length > 0)
      .filter((img) => {
        // Those below the screen wait to be scrolled to; ask for them now
        img.loading = 'eager'
        return !img.complete || !img.naturalWidth
      })
      .map((img) => img.currentSrc || img.src),
  )

// Each main page, its heading, and the fewest pictures its own part (not header or footer) shows
const PAGES: { path: string; heading: string | RegExp; photos: number; status?: number }[] = [
  { path: '/', heading: /./, photos: 7 },
  { path: '/about', heading: /./, photos: 5 },
  { path: '/sermons', heading: /./, photos: 1 },
  { path: '/sermons/example-sermon', heading: 'An Example Sermon About Grace', photos: 0 },
  { path: '/events', heading: 'Events', photos: 0 },
  { path: '/bulletins', heading: 'Bulletins', photos: 1 },
  { path: '/resources', heading: /./, photos: 2 },
  { path: '/contact', heading: /./, photos: 1 },
  { path: '/search?q=grace', heading: 'Search', photos: 0 },
  { path: '/no-such-page', heading: 'Page not found', photos: 0, status: 404 },
]

for (const { path, heading, photos, status = 200 } of PAGES) {
  for (const width of [320, 390, 1280]) {
    test(`${path} at ${width} wide`, async ({ page }) => {
      const errors: string[] = []
      page.on('pageerror', (error) => errors.push(error.message))
      page.on('console', (message) => {
        if (message.type() !== 'error') return
        const { url } = message.location()
        // The browser reports a missing page's own 404 as an error
        if (status === 404 && url === page.url() && message.text().includes('404')) return
        errors.push(`${message.text()} (${url})`)
      })
      await page.setViewportSize({ width, height: 800 })

      const response = await visit(page, path)
      expect(response?.status(), `${path} answered`).toBe(status)
      await expect(page.locator('h1'), `${path}: its one main heading`).toHaveText(heading)

      await expect
        .poll(() => unloadedPhotos(page), { message: `${path} at ${width}: photos not loaded` })
        .toEqual([])
      expect(
        await page.locator('main img').count(),
        `${path} at ${width}: photos in the page`,
      ).toBeGreaterThanOrEqual(photos)

      const sideways = await page.evaluate(
        () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
      )
      expect(sideways, `${path} at ${width}: pixels it scrolls sideways`).toBeLessThanOrEqual(0)
      expect(errors, `${path} at ${width}: console errors`).toEqual([])
    })
  }
}

test('the phone menu opens and closes from the keyboard', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 800 })
  await visit(page, '/')
  const button = page.getByRole('button', { name: 'Menu', exact: true })
  const menu = page.getByRole('dialog', { name: 'Menu' })
  const close = menu.getByRole('button', { name: 'Close menu' })
  await expect(menu).toBeHidden()

  await button.focus()
  await page.keyboard.press('Enter')
  await expect(menu).toBeVisible()
  await expect(close).toBeFocused()
  await page.keyboard.press('Escape')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()

  await page.keyboard.press('Space')
  await expect(close).toBeFocused()
  await page.keyboard.press('Enter')
  await expect(menu).toBeHidden()
  await expect(button).toBeFocused()
})

test("About's sections, which the home page links to, and its beliefs", async ({ page }) => {
  for (const [id, name] of [
    ['services', 'Services'],
    ['beliefs', 'What we believe'],
  ]) {
    await visit(page, `/about#${id}`)
    const section = page.locator(`section#${id}`)
    await expect(section.getByRole('heading', { level: 2, name })).toBeInViewport()
  }

  // The statement of faith's sections start closed, and open and close with a click
  const first = page.locator('#beliefs details').first()
  await expect(first).not.toHaveAttribute('open')
  await first.locator('summary').click()
  await expect(first).toHaveAttribute('open')
  await first.locator('summary').click()
  await expect(first).not.toHaveAttribute('open')
})

test('Resources asks YouTube for nothing until a click', async ({ page, outside }) => {
  await visit(page, '/resources')
  await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0)
  expect(outside.filter((url) => /youtube|ytimg/.test(new URL(url).hostname))).toEqual([])
})

test('Contact has its map, phone and email, and no second map below', async ({ page }) => {
  await visit(page, '/contact')
  // The map loads as it nears the screen (src/components/ChurchMap)
  await page.locator('main [data-page-map]').scrollIntoViewIfNeeded()
  const map = page.locator('main iframe[title*="Map of Coloma Bible Church"]')
  await expect(map).toHaveAttribute('loading', 'lazy')
  await expect(page.locator('main a[href^="tel:"]')).toHaveCount(1)
  await expect(page.locator('main a[href^="mailto:"]')).toHaveCount(1)
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
  await expect(page.locator('footer .footer-map')).toBeHidden()
  await expect(page.locator('footer iframe')).toHaveCount(0)
})

test("the footer's map loads only as it nears the screen", async ({ page }) => {
  await visit(page, '/about')
  const map = page.locator('footer iframe[title^="Map of Coloma Bible Church"]')
  await expect(page.locator('footer .footer-map')).toBeAttached()
  await expect(map).toHaveCount(0)
  await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
  await expect(map).toHaveCount(1)
})

test.describe('without JavaScript', () => {
  test.use({ javaScriptEnabled: false })

  // No route matches these, so they get src/app/global-not-found.tsx, which is sent whole
  for (const path of ['/about/x', '/no/such/deep/page']) {
    test(`${path} is the site's 404`, async ({ page }) => {
      const response = await page.goto(path)
      expect(response?.status()).toBe(404)
      await expect(page.locator('html')).toHaveAttribute('lang', 'en')
      await expect(page).toHaveTitle('Page not found | Coloma Bible Church')
      await expect(page.locator('h1')).toHaveText('Page not found')
      // Styled, between the site's header and footer
      await expect(page.locator('h1')).toHaveCSS('font-weight', '600')
      await expect(page.getByRole('navigation', { name: 'Main' })).toBeAttached()
      await expect(page.getByRole('contentinfo')).toContainText('All Rights Reserved')
      await expect(page.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
      await expect(page.getByRole('search', { name: 'Search the site' })).toBeAttached()
    })
  }
})

test("a sermon that isn't there shows the site's 404", async ({ page }) => {
  const response = await page.goto('/sermons/no-such-sermon-here')
  expect(response?.status()).toBe(404)
  await expect(page).toHaveTitle('Page not found | Coloma Bible Church')
  await expect(page.locator('h1')).toHaveText('Page not found')
  await expect(page.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
})
