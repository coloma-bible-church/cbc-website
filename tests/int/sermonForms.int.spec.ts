// @vitest-environment node
import type { Field, Payload, UploadField } from 'payload'
import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { OldSiteRecords } from '@/collections/OldSiteRecords'
import { Series } from '@/collections/Series'
import { SermonAudio } from '@/collections/SermonAudio'
import { Sermons } from '@/collections/Sermons'
import { Speakers } from '@/collections/Speakers'
import { DurationCell } from '@/components/DurationCell'
import { AddressField } from '@/fields/AddressField'
import { ErrorBelow, NoErrorTooltip } from '@/fields/ErrorBelow'
import { PHOTO_CHOICES } from '@/fields/photo'
import type { Sermon } from '@/payload-types'
import { startTestPayload } from '../helpers/testPayload'

// A field's state in the admin's form
const form = vi.hoisted(() => ({ field: { showError: false, errorMessage: undefined as unknown } }))

// Payload's admin pieces, as plain markup that shows what they were given
vi.mock('@payloadcms/ui', async () => {
  const { createElement: h } = await import('react')
  return {
    DefaultCell: ({ cellData, link }: { cellData?: unknown; link?: boolean }) =>
      h('span', { 'data-link': String(Boolean(link)) }, cellData == null ? '' : String(cellData)),
    SlugField: ({ field }: { field: { label?: string } }) =>
      h('input', { 'aria-label': field.label }),
    FieldDescription: ({ description }: { description?: string }) => h('p', null, description),
    useField: () => form.field,
  }
})

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/** Every field of a config, rows and other layout-only fields opened up */
const flatten = (fields: Field[]): Field[] =>
  fields.flatMap((field) =>
    'fields' in field && field.type !== 'array' && field.type !== 'group'
      ? flatten(field.fields)
      : [field],
  )
const fieldOf = (fields: Field[], name: string) => {
  const field = flatten(fields).find((f) => 'name' in f && f.name === name)
  if (!field) throw new Error(`no field ${name}`)
  return field as Field & { label?: unknown }
}
const admin = (field: Field) => field.admin as Record<string, unknown> & { description?: string }

describe('the forms', () => {
  it('label every slug Address, worded the same, with its help shown under it', () => {
    const descriptions = [Sermons, Speakers, Series].map(({ fields }) => {
      const slug = fieldOf(fields, 'slug')
      expect(slug.label).toBe('Address')
      expect(admin(slug).components).toMatchObject({
        Field: { path: '@/fields/AddressField#AddressField' },
      })
      return admin(slug).description
    })
    expect(descriptions).toEqual([
      expect.stringMatching(
        /^The end of the sermon’s web address: “2026-12-06-grace-alone” puts it at \/sermons\/2026-12-06-grace-alone\. Made from the date and title when it’s first saved, with the service added/,
      ),
      'The end of their page’s web address: “john-smith” puts it at /sermons/speakers/john-smith. ' +
        'Made from the name when they’re first saved.',
      'The end of the series’ web address: “romans” puts it at /sermons/series/romans. Made from ' +
        'the title when it’s first saved.',
    ])

    const html = renderToStaticMarkup(
      createElement(AddressField, {
        field: { name: 'slug', label: 'Address', admin: { description: 'Where it is.' } },
        path: 'slug',
      } as never),
    )
    expect(html).toBe(
      '<div class="address-field"><input aria-label="Address"/><p>Where it is.</p></div>',
    )
  })

  it('offer only images for a speaker’s photo and a series’ image, with the alt-text note', () => {
    for (const [fields, name, label] of [
      [Speakers.fields, 'photo', 'Photo'],
      [Series.fields, 'image', 'Image'],
    ] as const) {
      const field = fieldOf(fields, name) as UploadField
      expect(field).toMatchObject({ label, relationTo: 'media' })
      expect(field.filterOptions).toEqual(PHOTO_CHOICES)
      expect(admin(field).description).toMatch(/Alt text in Media\.$/)
      // Both sit in the same place on the page, beside the name, and say so the same way
      expect(admin(field).description).toMatch(
        /^Optional\. Shown .*beside .* \(under it on phones\)/,
      )
    }
  })

  it('show the old site’s id only on what was imported from it', () => {
    for (const { fields } of [Sermons, SermonAudio]) {
      const legacyId = fieldOf(fields, 'legacyId')
      expect(legacyId.label).toBe('Id on the old site')
      const condition = admin(legacyId).condition as (data: object) => boolean
      expect(condition({ legacyId: 597 })).toBe(true)
      expect(condition({ legacyId: null })).toBe(false)
      expect(condition({})).toBe(false)
    }
    // And the same words on the old site's records, which their sidebars link to
    expect(fieldOf(OldSiteRecords.fields, 'oldId').label).toBe('Id on the old site')
  })

  it('label the passage numbers in sentence case', () => {
    const passages = fieldOf(Sermons.fields, 'passages') as Extract<Field, { type: 'array' }>
    expect(
      ['book', 'startChapter', 'startVerse', 'endChapter', 'endVerse'].map(
        (name) => fieldOf(passages.fields, name).label,
      ),
    ).toEqual(['Book', 'Start chapter', 'Start verse', 'End chapter', 'End verse'])
  })

  it('show a passage number’s error in full under it, not in a tooltip too narrow for it', () => {
    const passages = fieldOf(Sermons.fields, 'passages') as Extract<Field, { type: 'array' }>
    expect(admin(fieldOf(passages.fields, 'endVerse')).components).toEqual({
      Description: '@/fields/ErrorBelow#ErrorBelow',
      Error: '@/fields/ErrorBelow#NoErrorTooltip',
    })
    const below = () =>
      renderToStaticMarkup(createElement(ErrorBelow, { path: 'passages.0.endVerse' }))
    expect(below()).toBe('')
    // Before the editor tries to publish, nothing; then the message in full
    form.field = { showError: false, errorMessage: 'The passage ends before it starts.' }
    expect(below()).toBe('')
    form.field = { showError: true, errorMessage: 'The passage ends before it starts.' }
    // Announced as it appears; its id is the input's (Payload's field-passages__0__endVerse) and
    // "-error", for the input's aria-describedby
    expect(below()).toBe(
      '<p class="field-description" id="field-passages__0__endVerse-error" role="alert" ' +
        'style="color:var(--theme-error-650)">The passage ends before it starts.</p>',
    )
    expect(renderToStaticMarkup(createElement(NoErrorTooltip))).toBe('')
  })

  it('list recordings’ lengths as the player shows them', () => {
    expect(admin(fieldOf(SermonAudio.fields, 'duration')).components).toEqual({
      Cell: '@/components/DurationCell#DurationCell',
    })
    const cell = (cellData: unknown, link = false) =>
      renderToStaticMarkup(createElement(DurationCell, { cellData, link } as never))
    expect(cell(2710)).toBe('<span data-link="false">45:10</span>')
    expect(cell(3725.6)).toBe('<span data-link="false">1:02:05</span>')
    expect(cell(59)).toBe('<span data-link="false">0:59</span>')
    // Payload's own cell links the first column and says when there's no length yet
    expect(cell(2710, true)).toBe('<span data-link="true">45:10</span>')
    expect(cell(null)).toBe('<span data-link="false"></span>')
  })
})

describe('with Payload', () => {
  let payload: Payload
  let stop: () => Promise<void>
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermonForms'))
  })

  afterAll(async () => {
    await stop?.()
  })

  // As the admin saves a new one: generation on, the slug left to the site
  const create = (data: Partial<Sermon>, { draft = false } = {}) =>
    payload.create({
      collection: 'sermons',
      data: {
        title: 'Grace Alone',
        date: '2026-12-06T16:00:00Z',
        slug: '',
        generateSlug: true,
        _status: draft ? 'draft' : 'published',
        ...data,
      },
      draft,
      context,
    })
  const update = (id: number, data: Partial<Sermon>, { draft = false } = {}) =>
    payload.update({ collection: 'sermons', id, data, draft, context })

  describe('a sermon’s address', () => {
    it('adds the service when another sermon, drafts included, has the same date and title', async () => {
      const morning = await create({ service: 'morning' })
      expect(morning.slug).toBe('2026-12-06-grace-alone')

      const evening = await create({ date: '2026-12-06T23:00:00Z', service: 'evening' })
      expect(evening).toMatchObject({ slug: '2026-12-06-grace-alone-evening', generateSlug: false })
      const school = await create({ date: '2026-12-06T14:45:00Z', service: 'sunday-school' })
      expect(school.slug).toBe('2026-12-06-grace-alone-sunday-school')

      // A draft holds its address as much as a published sermon does
      const draft = await create({ title: 'Faith Alone', service: 'morning' }, { draft: true })
      expect(draft.slug).toBe('2026-12-06-faith-alone')
      const other = await create({ title: 'Faith Alone', service: 'other' })
      expect(other.slug).toBe('2026-12-06-faith-alone-other')

      // Then a number, for the same title at the same service
      const again = await create(
        { date: '2026-12-06T23:30:00Z', service: 'other' },
        { draft: true },
      )
      expect(again.slug).toBe('2026-12-06-grace-alone-other')
      const thrice = await create(
        { date: '2026-12-06T23:45:00Z', service: 'other' },
        { draft: true },
      )
      expect(thrice.slug).toBe('2026-12-06-grace-alone-other-2')
    })

    it('keeps it through later saves, and keeps one someone chose', async () => {
      const first = await create({
        title: 'Kept',
        date: '2026-12-13T16:00:00Z',
        service: 'morning',
      })
      const second = await create({
        title: 'Kept',
        date: '2026-12-13T23:00:00Z',
        service: 'evening',
      })
      expect(second.slug).toBe('2026-12-13-kept-evening')
      expect((await update(second.id, { description: 'Edited' })).slug).toBe(
        '2026-12-13-kept-evening',
      )
      // Saving the first doesn't find itself in the way
      expect((await update(first.id, { generateSlug: true })).slug).toBe('2026-12-13-kept')

      const chosen = await create({
        title: 'Kept',
        date: '2026-12-13T18:00:00Z',
        service: 'other',
        slug: 'kept-at-christmas',
        generateSlug: false,
      })
      expect(chosen.slug).toBe('kept-at-christmas')
      expect((await update(chosen.id, { title: 'Kept, Again' })).slug).toBe('kept-at-christmas')
    })

    it('doesn’t change on a new title once the sermon is saved', async () => {
      const sermon = await create({ title: 'First Title', date: '2026-12-20T16:00:00Z' })
      expect((await update(sermon.id, { title: 'Second Title' })).slug).toBe(
        '2026-12-20-first-title',
      )
      // One whose generation setting was never saved, as before the slug field had one
      await payload.db.updateOne({
        collection: 'sermons',
        id: sermon.id,
        data: { generateSlug: null },
      })
      expect((await update(sermon.id, { title: 'Third Title' })).slug).toBe(
        '2026-12-20-first-title',
      )
    })

    it('stays within the usual length with a long title', async () => {
      const title = 'A Very Long Sermon Title '.repeat(6).trim()
      await create({ title, date: '2026-12-27T16:00:00Z', service: 'morning' })
      const evening = await create({ title, date: '2026-12-27T23:00:00Z', service: 'evening' })
      expect(evening.slug).toMatch(/^2026-12-27-a-very-long-sermon-title-.*-evening$/)
      expect(evening.slug.length).toBeLessThanOrEqual(91)
    })
  })

  describe('passages', () => {
    const rejected = (path: string, message: string) => ({
      data: { errors: expect.arrayContaining([expect.objectContaining({ path, message })]) },
    })

    it('are checked against the book as the sermon is published', async () => {
      const day = (n: number) => `2026-11-${String(n).padStart(2, '0')}T16:00:00Z`
      await expect(
        create({ date: day(1), passages: [{ book: 'Jude', startChapter: 3 }] }),
      ).rejects.toMatchObject(rejected('passages.0.startChapter', 'Jude has only 1 chapter.'))
      await expect(
        create({
          date: day(2),
          passages: [
            { book: 'John', startChapter: 3 },
            { book: 'Rom', startChapter: 9, startVerse: 5, endChapter: 8 },
          ],
        }),
      ).rejects.toMatchObject(
        rejected('passages.1.endChapter', 'The passage ends before it starts.'),
      )
      await expect(
        create({ date: day(3), passages: [{ book: 'John', startVerse: 16 }] }),
      ).rejects.toMatchObject(rejected('passages.0.startVerse', 'Give the chapter for verse 16.'))

      // Psalms keeps its 150 chapters; the number fields' own limits still apply
      const psalm = await create({ date: day(4), passages: [{ book: 'Ps', startChapter: 150 }] })
      expect(psalm.passageLabel).toBe('Psalms 150')
      await expect(
        create({ date: day(5), passages: [{ book: 'Ps', startChapter: 0 }] }),
      ).rejects.toMatchObject({
        data: { errors: [expect.objectContaining({ path: 'passages.0.startChapter' })] },
      })
    })

    it('aren’t checked in a draft, only when it’s published', async () => {
      const draft = await create(
        {
          date: '2026-11-08T16:00:00Z',
          passages: [{ book: 'John', startChapter: 3, startVerse: 21, endVerse: 16 }],
        },
        { draft: true },
      )
      await expect(update(draft.id, { _status: 'published' })).rejects.toMatchObject(
        rejected('passages.0.endVerse', 'The passage ends before it starts.'),
      )
      const fixed = await update(draft.id, {
        _status: 'published',
        passages: [{ book: 'John', startChapter: 3, startVerse: 16, endVerse: 21 }],
      })
      expect(fixed.passageLabel).toBe('John 3:16–21')
    })

    it('don’t hold back a scheduled publish, which has nobody to show the message to', async () => {
      const draft = await create(
        { date: '2026-11-15T16:00:00Z', passages: [{ book: 'Jude', startChapter: 3 }] },
        { draft: true },
      )
      await payload.jobs.queue({
        task: 'schedulePublish',
        input: { type: 'publish', doc: { relationTo: 'sermons', value: draft.id } },
      })
      await payload.jobs.run()
      const sermon = await payload.findByID({ collection: 'sermons', id: draft.id, depth: 0 })
      expect(sermon).toMatchObject({ _status: 'published', passageLabel: 'Jude 3' })

      // Publishing it by hand still checks them
      await expect(
        update(draft.id, { passages: [{ book: 'Jude', startChapter: 4 }] }),
      ).rejects.toMatchObject(rejected('passages.0.startChapter', 'Jude has only 1 chapter.'))
    })
  })
})
