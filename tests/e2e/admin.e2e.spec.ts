// Signing in and out of the admin in a real browser, on the build that's deployed
import { expect, test } from '@playwright/test'

import { ADMIN } from './account'

// Wide enough for the admin's menu, with Log out in it, to start open
test.use({ viewport: { width: 1600, height: 900 } })

test('Log out ends at the sign-in form, even when the server misses the first request', async ({
  page,
}) => {
  const signInForm = page.locator('input[name=password]')
  const logOut = page.getByRole('link', { name: 'Log out' })
  const signIn = async () => {
    await page.locator('input[name=email]').fill(ADMIN.email)
    await signInForm.fill(ADMIN.password)
    await page.getByRole('button', { name: 'Login' }).click()
    await expect(logOut).toBeVisible()
  }

  await page.goto('/admin')
  await signIn()
  await logOut.click()
  await expect(signInForm).toBeVisible()

  // Signing in again right away lasts
  await signIn()
  await page.reload()
  await expect(logOut).toBeVisible()

  // As while a new version of the site takes over. Payload alone would now show the dashboard,
  // still signed in, and say "You have been logged out successfully."
  let missed = 0
  await page.route('**/api/users/logout', (route) =>
    missed++ ? route.continue() : route.fulfill({ status: 503 }),
  )
  await logOut.click()
  await expect(signInForm).toBeVisible()
  expect(missed).toBe(2)
  await page.goto('/admin')
  await expect(signInForm).toBeVisible()
})
