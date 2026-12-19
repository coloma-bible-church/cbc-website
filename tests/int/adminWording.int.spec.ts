// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it, vi } from 'vitest'

import { Users } from '@/collections/Users'
import configPromise from '@/payload.config'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Building the whole config can take a while when other test files run beside this one
vi.setConfig({ testTimeout: 60_000 })

describe('times in the admin', () => {
  it('take Coloma’s time zone from the one place that names it', () => {
    const src = path.resolve(process.cwd(), 'src')
    const naming = readdirSync(src, { recursive: true, encoding: 'utf8' })
      .filter((file) => /\.tsx?$/.test(file))
      .filter((file) => readFileSync(path.join(src, file), 'utf8').includes('America/Detroit'))
      .map((file) => file.split(path.sep).join('/'))
    // TIME_ZONE; everything else imports it
    expect(naming).toEqual(['sermons/services.ts'])
  })
})

describe('the admin’s help', () => {
  it('says on each global saved straight to the website that a save changes it at once', async () => {
    const config = await configPromise
    const live = config.globals.filter(
      (global) => global.admin.hidden !== true && !(global.versions && global.versions.drafts),
    )
    expect(live.map(({ slug }) => slug)).toContain('header')
    for (const global of live) {
      expect(global.admin.description, global.slug).toMatch(
        / Saving changes the website at once\.$/,
      )
    }
  })

  it('asks for an account’s name in words that suit whoever fills it in', () => {
    // An admin, for a new account, or its owner later
    const name = Users.fields.find((field) => 'name' in field && field.name === 'name')
    const description = String(name?.admin && 'description' in name.admin && name.admin.description)
    expect(description).toContain('GroupMe announcements they post end with it.')
    expect(description).not.toMatch(/\byour?\b/i)
  })
})
