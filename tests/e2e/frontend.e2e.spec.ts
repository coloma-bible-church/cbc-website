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
})
