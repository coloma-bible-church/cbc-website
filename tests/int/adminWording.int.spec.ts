// @vitest-environment node
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { formatDate } from '@payloadcms/ui/shared'
import { getLocalI18n, type Field } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import { SNAPSHOT_WINDOW } from '@/bulletins/sunday'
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
    expect(naming).toEqual(['utilities/churchTime.ts'])
  })

  it('end as the site writes a time, in Payload’s own lists and beside each document', async () => {
    const config = await configPromise
    // Payload writes them with these patterns, as the browser shows them
    const i18n = await getLocalI18n({ config, language: 'en' })
    const write = (pattern: string | undefined) => {
      expect(pattern).toBeTruthy()
      // On this computer's own clock, as a browser's would be
      return [16, 0].map((hour) =>
        formatDate({ date: new Date(2026, 11, 19, hour, 5), i18n, pattern: pattern! }),
      )
    }
    const whenColumn = (slug: string) => {
      const collection = config.collections.find((each) => each.slug === slug)
      const field = collection?.fields.find((each) => 'name' in each && each.name === 'createdAt')
      return field?.type === 'date' ? field.admin?.date?.displayFormat : undefined
    }

    // All activity's and Messages' When: Recent activity's "Dec 19, 4:05 pm", with its year
    for (const slug of ['activity', 'messages']) {
      expect(write(whenColumn(slug)), slug).toEqual([
        'Dec 19, 2026, 4:05\u00a0pm',
        'Dec 19, 2026, 12:05\u00a0am',
      ])
    }
    // Created and Updated, in every list's columns and beside each document
    expect(write(config.admin.dateFormat)).toEqual([
      'December 19, 2026, 4:05\u00a0pm',
      'December 19, 2026, 12:05\u00a0am',
    ])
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

  it('gives the bulletin snapshot’s time from the one place that sets it', async () => {
    const config = await configPromise
    // Every description in the admin: the lists', the globals', and their fields' and tabs'
    const descriptions: string[] = []
    const add = (description: unknown) => {
      if (typeof description === 'string') descriptions.push(description)
    }
    const walk = (fields: Field[]) => {
      for (const field of fields) {
        if (field.admin && 'description' in field.admin) add(field.admin.description)
        if ('fields' in field) walk(field.fields)
        if (field.type === 'tabs') {
          for (const tab of field.tabs) {
            add(tab.description)
            walk(tab.fields)
          }
        }
        if (field.type === 'blocks') {
          for (const block of field.blocks) if (typeof block === 'object') walk(block.fields)
        }
      }
    }
    for (const entity of [...config.collections, ...config.globals]) {
      add(entity.admin.description)
      walk(entity.fields)
    }

    const snapshot = descriptions.filter((description) => /every Sunday/i.test(description))
    // Bulletins' own, and the home page's and Resources page's bulletin tabs
    expect(snapshot).toHaveLength(3)
    for (const description of snapshot) {
      expect(description).toContain(`very Sunday ${SNAPSHOT_WINDOW}`)
    }
  })
})
