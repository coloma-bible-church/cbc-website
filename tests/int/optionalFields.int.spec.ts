// @vitest-environment node
// One way to mark a field an editor may leave empty, everywhere in the admin: its help starts with
// "Optional.", and its label says nothing about it (a collection's labels are its list's column
// headings, and one convention beats two)
import type { Block, Field } from 'payload'
import { describe, expect, it, vi } from 'vitest'

import configPromise from '@/payload.config'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

// Building the whole config can take a while when other test files run beside this one
vi.setConfig({ testTimeout: 60_000 })

type Found = { at: string; field: Field }

/**
 * Every field of a collection or global, by its path ("hero.buttons"; a named tab is a group, and
 * a block's fields are under its slug: "layout.band.heading")
 */
function fieldsIn(fields: Field[], prefix: string): Found[] {
  return fields.flatMap((field): Found[] => {
    const at = 'name' in field && field.name ? `${prefix}.${field.name}` : prefix
    const own: Found[] = 'name' in field && field.name ? [{ at, field }] : []
    if (field.type === 'tabs') {
      return field.tabs.flatMap((tab) =>
        fieldsIn(tab.fields, 'name' in tab && tab.name ? `${prefix}.${tab.name}` : prefix),
      )
    }
    if (field.type === 'blocks') {
      const blocks = field.blocks.filter((block): block is Block => typeof block === 'object')
      return [...own, ...blocks.flatMap((block) => fieldsIn(block.fields, `${at}.${block.slug}`))]
    }
    if ('fields' in field) return [...own, ...fieldsIn(field.fields, at)]
    return own
  })
}

const allFields = async () => {
  const config = await configPromise
  return [...config.collections, ...config.globals].flatMap((entity) =>
    fieldsIn(entity.fields, entity.slug),
  )
}

const description = (field: Field) =>
  field.admin && 'description' in field.admin && typeof field.admin.description === 'string'
    ? field.admin.description
    : undefined

/** The fixed pages' globals, each with a photo at its top and a "Search engines and sharing" tab */
const FIXED_PAGES = ['home-page', 'about-page', 'sermons-page', 'resources-page', 'contact-page']

describe('an optional field', () => {
  it('says so at the start of its help, never in its label', async () => {
    const fields = await allFields()
    // Payload fills in labels the config leaves out, so every field is here
    expect(fields.length).toBeGreaterThan(100)
    for (const { at, field } of fields) {
      const label = 'label' in field ? field.label : undefined
      if (typeof label === 'string') expect(label, at).not.toMatch(/optional/i)
      const help = description(field)
      // "Optional." and then the rest, never "Optional:" or "optional" further on
      if (help && /optional/i.test(help)) expect(help, at).toMatch(/^Optional\.( |$)/)
    }
  })

  it('is one an editor really may leave empty', async () => {
    const marked = (await allFields()).filter(({ field }) =>
      description(field)?.startsWith('Optional.'),
    )
    expect(marked.length).toBeGreaterThan(20)
    for (const { at, field } of marked) {
      expect('required' in field && field.required, at).toBeFalsy()
      if (field.type === 'array') expect(field.minRows ?? 0, at).toBe(0)
    }
  })

  it('is marked wherever the site copes with it empty', async () => {
    const help = new Map((await allFields()).map(({ at, field }) => [at, description(field)]))
    // Each shows nothing, or its fallback, when empty: the footer, the Contact page and the
    // structured data leave out a missing phone number or email address
    for (const at of [
      'site-settings.serviceTimes.shortName',
      'site-settings.phone',
      'site-settings.email',
      'site-settings.contactFormRecipient',
      'contact-page.body.intro',
      'contact-page.body.note',
      'home-page.hero.buttons',
      'about-page.services.name',
      'about-page.beliefs.fullStatement',
      'sermons-page.latest.intro',
      'sermons-page.archive.intro',
      'hymns.youtubeUrl',
      'pages.layout.pageHeading.heading',
      'pages.layout.pageHeading.intro',
      'pages.layout.pageHeading.photo',
      'pages.layout.band.label',
      'pages.layout.band.heading',
      'pages.layout.photoAndText.buttons',
      'pages.layout.photoRows.heading',
      'pages.layout.photoRows.rows.detail',
      'pages.layout.photoRows.rows.lines',
      'pages.layout.questions.heading',
      // Each falls back to a built-in photo, or to words or a picture of the site's own
      ...FIXED_PAGES.flatMap((page) => [
        `${page}.hero.photo`,
        `${page}.meta.description`,
        `${page}.meta.image`,
      ]),
      'pages.meta.description',
      'pages.meta.image',
      'home-page.whatToExpect.photo',
      'home-page.community.photos',
      'about-page.services.photo',
      // With neither a PDF nor an address, the constitution's buttons disappear
      'about-page.constitution.file',
      'about-page.constitution.url',
      // The page leaves it out, and search results and the podcast describe the sermon instead
      'sermons.description',
      // The page, its card and the podcast leave out a missing passage; without a recording,
      // the page says there's none and the podcast leaves the sermon out. (Every sermon should
      // name its speaker, so Speaker isn't marked, though the pages cope without one.)
      'sermons.passages',
      'sermons.audio',
    ]) {
      expect(help.get(at), at).toMatch(/^Optional\.( |$)/)
    }
  })

  it('is marked whenever its help says what leaving it empty does', async () => {
    const leftEmpty = (await allFields()).filter(({ field }) =>
      /\bLeave empty\b/.test(description(field) ?? ''),
    )
    expect(leftEmpty.length).toBeGreaterThan(20)
    for (const { at, field } of leftEmpty) {
      expect(description(field), at).toMatch(/^Optional\.( |$)/)
    }
  })

  it('is marked when it’s a file an editor may leave out', async () => {
    // A photo, a PDF or a recording: each has a fallback, or the page leaves it out
    const files = (await allFields()).filter(
      ({ field }) => field.type === 'upload' && !field.required && !field.admin?.readOnly,
    )
    expect(files.length).toBeGreaterThan(15)
    for (const { at, field } of files) {
      expect(description(field), at).toMatch(/^Optional\.( |$)/)
    }
  })
})
