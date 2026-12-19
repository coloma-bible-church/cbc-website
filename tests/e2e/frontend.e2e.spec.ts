import { test, expect } from '@playwright/test'

// The dev database may hold edited content, so these check the home page's structure, not its words
test.describe('Frontend', () => {
  test('can load homepage', async ({ page }) => {
    await page.goto('http://localhost:3000')
    await expect(page).toHaveTitle(/Coloma Bible Church/)

    const heading = page.locator('h1')
    await expect(heading).toHaveCount(1)
    await expect(heading).not.toBeEmpty()

    // The hero comes first, under the header's see-through bar, and its photo loads
    const hero = page.locator('main > :first-child')
    await expect(hero).toHaveAttribute('data-header-overlay')
    const photo = hero.locator('img').first()
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)))
      .toBeGreaterThan(0)

    // The bulletin, sermon and hymns boxes
    await expect(page.locator('section[aria-labelledby^="panel-"] h2')).toHaveCount(3)

    await expect(page.getByRole('navigation', { name: 'Main' })).toBeAttached()
    await expect(page.getByRole('contentinfo')).toContainText('All Rights Reserved')
  })

  test('home page fits a phone without scrolling sideways', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 })
    await page.goto('http://localhost:3000')
    await expect(page.locator('h1')).toHaveCount(1)
    // The photo strip scrolls inside itself; the page doesn't
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - window.innerWidth,
    )
    expect(overflow).toBeLessThanOrEqual(0)
  })

  // The hero comes first, under the header's see-through bar, with one heading, and its photo loads
  const expectHero = async (page: import('@playwright/test').Page) => {
    const heading = page.locator('h1')
    await expect(heading).toHaveCount(1)
    await expect(heading).not.toBeEmpty()
    const hero = page.locator('main > :first-child')
    await expect(hero).toHaveAttribute('data-header-overlay')
    const photo = hero.locator('img').first()
    await expect
      .poll(() => photo.evaluate((img: HTMLImageElement) => (img.complete ? img.naturalWidth : 0)))
      .toBeGreaterThan(0)
  }

  test('can load the About page, and its sections the home page links to', async ({ page }) => {
    await page.goto('http://localhost:3000/about')
    await expect(page).toHaveTitle(/About/)
    await expectHero(page)

    // The home page's Plan a Visit and What to Expect buttons go to these
    for (const [id, name] of [
      ['services', 'Services'],
      ['beliefs', 'What we believe'],
    ]) {
      await page.goto(`http://localhost:3000/about#${id}`)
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

    await expect(page.getByRole('navigation', { name: 'Main' })).toBeAttached()
    await expect(page.getByRole('contentinfo')).toContainText('All Rights Reserved')
  })

  test('can load the Resources page, without asking YouTube for anything', async ({ page }) => {
    const youtube: string[] = []
    page.on('request', (request) => {
      if (
        /(^|\.)(youtube\.com|youtube-nocookie\.com|ytimg\.com)$/.test(new URL(request.url()).host)
      ) {
        youtube.push(request.url())
      }
    })
    await page.goto('http://localhost:3000/resources')
    await expect(page).toHaveTitle('Resources | Coloma Bible Church')
    await expectHero(page)
    await expect(page.locator('main h2')).toHaveCount(2)
    // A hymn's player loads only after a click
    await expect(page.locator('iframe[src*="youtube"]')).toHaveCount(0)
    expect(youtube).toEqual([])
  })

  test('can load the Contact page, with its map, phone and email', async ({ page }) => {
    await page.goto('http://localhost:3000/contact')
    await expect(page).toHaveTitle('Contact | Coloma Bible Church')
    await expectHero(page)
    // The map loads as it nears the screen (src/components/ChurchMap)
    await page.locator('main [data-page-map]').scrollIntoViewIfNeeded()
    await expect(page.locator('main iframe[title*="Map of Coloma Bible Church"]')).toHaveCount(1)
    await expect(page.locator('main iframe[title*="Map of Coloma Bible Church"]')).toHaveAttribute(
      'loading',
      'lazy',
    )
    await expect(page.locator('main a[href^="tel:"]')).toHaveCount(1)
    await expect(page.locator('main a[href^="mailto:"]')).toHaveCount(1)
    // The footer's map is left out, and never loads, beside the page's own
    await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    await expect(page.locator('footer .footer-map')).toBeHidden()
    await expect(page.locator('footer iframe')).toHaveCount(0)
  })

  test("loads the footer's map only as it nears the screen", async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 })
    // Once the page has settled, so a map that loaded at once would be there
    await page.goto('http://localhost:3000/about', { waitUntil: 'networkidle' })
    const map = page.locator('footer iframe[title^="Map of Coloma Bible Church"]')
    await expect(page.locator('footer .footer-map')).toBeAttached()
    await expect(map).toHaveCount(0)
    await page.getByRole('contentinfo').scrollIntoViewIfNeeded()
    await expect(map).toHaveCount(1)
  })

  // The site's 404: its header, a SemiBold heading (not Poppins Thin), the way home and the search
  const expectNotFound = async (page: import('@playwright/test').Page) => {
    await expect(page).toHaveTitle('Page not found | Coloma Bible Church')
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeAttached()
    const heading = page.locator('h1')
    await expect(heading).toHaveCount(1)
    await expect(heading).toHaveText('Page not found')
    await expect(heading).toHaveCSS('font-weight', '600')
    await expect(page.getByRole('link', { name: 'Go home' })).toHaveAttribute('href', '/')
    await expect(page.getByRole('search', { name: 'Search the site' })).toBeAttached()
    await expect(page.getByRole('contentinfo')).toContainText('All Rights Reserved')
  }

  test.describe('without JavaScript', () => {
    test.use({ javaScriptEnabled: false })

    // No route matches these, so they get src/app/global-not-found.tsx, which is sent whole
    for (const path of ['/about/x', '/no/such/deep/page']) {
      test(`${path} is the site's 404`, async ({ page }) => {
        const response = await page.goto(`http://localhost:3000${path}`)
        expect(response?.status()).toBe(404)
        await expect(page.locator('html')).toHaveAttribute('lang', 'en')
        await expectNotFound(page)
      })
    }

    // The sermon page calls notFound(), whose page is drawn only with JavaScript (see
    // src/app/(frontend)/not-found.tsx), but its status and title are in the HTML
    test("a sermon that isn't there is a 404 by its title", async ({ page }) => {
      const response = await page.goto('http://localhost:3000/sermons/no-such-sermon-here')
      expect(response?.status()).toBe(404)
      await expect(page).toHaveTitle('Page not found | Coloma Bible Church')
    })
  })

  test("a sermon that isn't there shows the site's 404", async ({ page }) => {
    const response = await page.goto('http://localhost:3000/sermons/no-such-sermon-here')
    expect(response?.status()).toBe(404)
    await expectNotFound(page)
  })

  for (const path of ['/about', '/resources', '/contact']) {
    test(`${path} fits a phone without scrolling sideways`, async ({ page }) => {
      await page.setViewportSize({ width: 390, height: 844 })
      await page.goto(`http://localhost:3000${path}`)
      await expect(page.locator('h1')).toHaveCount(1)
      const overflow = await page.evaluate(
        () => document.documentElement.scrollWidth - window.innerWidth,
      )
      expect(overflow).toBeLessThanOrEqual(0)
    })
  }
})
