import { test, expect } from '@playwright/test'

test.describe('Frontend', () => {
  test('can load homepage', async ({ page }) => {
    await page.goto('http://localhost:3000')
    await expect(page).toHaveTitle(/Coloma Bible Church/)
    const heading = page.locator('h1').first()
    await expect(heading).toHaveText('Coloma Bible Church')
    await expect(page.getByRole('navigation', { name: 'Main' })).toBeAttached()
    await expect(page.getByRole('contentinfo')).toContainText('All Rights Reserved')
  })
})
