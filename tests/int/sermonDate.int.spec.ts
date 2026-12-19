// @vitest-environment node
import type { DateField, Field, Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { Sermons } from '@/collections/Sermons'
import { KEEP_SERMON_TIME, sermonTime } from '@/collections/Sermons/hooks/sermonTime'
import type { Sermon } from '@/payload-types'
import { importContext, sermonDates } from '@/sermons/importMapping'
import { localDate, SERVICES, serviceTime, type Service } from '@/sermons/services'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

/** What Payload's day-only date picker sends for a day, wherever the editor is: noon UTC */
const picked = (day: string) => `${day}T12:00:00.000Z`

const dateField = (fields: Field[]): DateField => {
  for (const field of fields) {
    if (field.type === 'date' && field.name === 'date') return field
    if (field.type === 'row') {
      const found = field.fields.find((f): f is DateField => f.type === 'date' && f.name === 'date')
      if (found) return found
    }
  }
  throw new Error('no date field')
}

describe('a sermon’s date in the form', () => {
  it('is a day, shown with its year, and its help says the service sets the time', () => {
    const { admin } = dateField(Sermons.fields)
    expect(admin?.date).toEqual({ pickerAppearance: 'dayOnly', displayFormat: 'MMMM d, yyyy' })
    expect(admin?.description).toBe('The day it was preached. Its service sets the time.')
  })
})

describe('a service’s time', () => {
  it('is the time SERVICES gives it, and noon for one it doesn’t know, as for Other', () => {
    expect(SERVICES.map(({ value }) => [value, serviceTime(value)])).toEqual([
      ['sunday-school', '09:45'],
      ['morning', '11:00'],
      ['evening', '18:00'],
      ['other', '12:00'],
    ])
    for (const unknown of [null, undefined, '', 'vespers']) {
      expect(serviceTime(unknown)).toBe('12:00')
    }
  })

  // One lookup for both: a sermon saved in the admin and one the import times are at the same
  // time for the same day and service
  it('is the same for a sermon an editor saves and one the import brings in', () => {
    const saved = (service: Service | null) =>
      (sermonTime as unknown as (args: object) => Partial<Sermon>)({
        context: {},
        data: { date: picked('2026-12-06'), service },
        operation: 'create',
      }).date
    const imported = sermonDates(
      SERVICES.map(({ value }, i) => ({ legacyId: i, day: '2026-12-06', service: value })),
    )
    SERVICES.forEach(({ value }, i) => expect(saved(value), value).toBe(imported.get(i)))
    expect(saved(null)).toBe(imported.get(SERVICES.findIndex(({ value }) => value === 'other')))
  })
})

describe('with Payload', () => {
  let payload: Payload
  let stop: () => Promise<void>
  // Hooks would otherwise ask Next.js to revalidate pages
  const context = { disableRevalidate: true }

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('sermonDate'))
  })

  afterAll(async () => {
    await stop?.()
  })

  // Published unless told otherwise, as an editor saves it in the admin
  const sermon = (
    data: Partial<Sermon> & Pick<Sermon, 'date'>,
    { draft = false, as = context as Record<string, unknown> } = {},
  ) =>
    payload.create({
      collection: 'sermons',
      data: { title: 'A Sermon', slug: '', _status: draft ? 'draft' : 'published', ...data },
      draft,
      context: as,
    })
  const edit = (
    id: number,
    data: Partial<Sermon>,
    { draft = false, as = context as Record<string, unknown> } = {},
  ) => payload.update({ collection: 'sermons', id, data, draft, context: as })
  // What the admin's form sends back: every field as it was loaded, with the changes on top
  const save = async (id: number, changes: Partial<Sermon>, options?: { draft?: boolean }) => {
    const loaded = await payload.findByID({ collection: 'sermons', id, depth: 0, draft: true })
    const { id: _id, createdAt: _c, updatedAt: _u, ...fields } = loaded
    return edit(id, { ...fields, ...changes }, options)
  }

  it('is the day picked at its service’s time in Coloma', async () => {
    // Sunday, December 6, 2026, Eastern Standard Time (UTC-5)
    const times = {
      'sunday-school': '2026-12-06T14:45:00.000Z',
      morning: '2026-12-06T16:00:00.000Z',
      evening: '2026-12-06T23:00:00.000Z',
      other: '2026-12-06T17:00:00.000Z',
    } as const
    for (const [service, time] of Object.entries(times)) {
      const created = await sermon({
        title: `Grace at ${service}`,
        date: picked('2026-12-06'),
        service: service as Sermon['service'],
      })
      expect(created.date, service).toBe(time)
      // The evening one is after midnight UTC's day ends, but its address has the day it was
      // preached
      expect(created.slug, service).toMatch(/^2026-12-06-grace-at-/)
    }
    // A sermon without a service, like the import's unknown ones, at noon
    const unknown = await sermon({ title: 'No Service', date: picked('2026-12-06'), service: null })
    expect(unknown.date).toBe('2026-12-06T17:00:00.000Z')
  })

  it('keeps its day on the Sundays the clocks change', async () => {
    // March 8, 2026: Daylight Saving Time starts at 2 AM (UTC-4 from then)
    const spring = [
      ['sunday-school', '2026-03-08T13:45:00.000Z'],
      ['morning', '2026-03-08T15:00:00.000Z'],
      ['evening', '2026-03-08T22:00:00.000Z'],
    ] as const
    // November 1, 2026: it ends at 2 AM (UTC-5 from then)
    const fall = [
      ['sunday-school', '2026-11-01T14:45:00.000Z'],
      ['morning', '2026-11-01T16:00:00.000Z'],
      ['evening', '2026-11-01T23:00:00.000Z'],
    ] as const
    for (const [day, services] of [
      ['2026-03-08', spring],
      ['2026-11-01', fall],
    ] as const) {
      for (const [service, time] of services) {
        const created = await sermon({ title: `Clocks ${service}`, date: picked(day), service })
        expect(created.date, `${day} ${service}`).toBe(time)
        expect(localDate(created.date)).toBe(day)
        expect(created.slug).toBe(`${day}-clocks-${service}`)
      }
    }
  })

  it('takes a bare day from a script as that day, its address included', async () => {
    // Midnight UTC is the evening before in Coloma: the day must not slip back
    const created = await sermon({ title: 'Bare Day', date: '2026-03-15', service: 'morning' })
    expect(created.date).toBe('2026-03-15T15:00:00.000Z')
    expect(created.slug).toBe('2026-03-15-bare-day')
  })

  it('moves the time with a change of service, on the same day', async () => {
    const created = await sermon({
      title: 'Service Change',
      date: picked('2026-12-13'),
      service: 'morning',
    })
    expect(created.date).toBe('2026-12-13T16:00:00.000Z')

    // As the admin saves it: the date comes back as stored
    const evening = await save(created.id, { service: 'evening' })
    expect(evening.date).toBe('2026-12-13T23:00:00.000Z')
    expect(evening.slug).toBe(created.slug)
    // An API update that sends only the service keeps the stored day
    const school = await edit(created.id, { service: 'sunday-school' })
    expect(school.date).toBe('2026-12-13T14:45:00.000Z')
    // Cleared, it's at noon
    const none = await save(created.id, { service: null })
    expect(none.date).toBe('2026-12-13T17:00:00.000Z')
  })

  it('puts a new day at the service’s time, a draft’s included', async () => {
    const created = await sermon({
      title: 'Day Change',
      date: picked('2026-12-20'),
      service: 'other',
    })
    expect(created.date).toBe('2026-12-20T17:00:00.000Z')

    const moved = await save(created.id, { date: picked('2026-12-27') })
    expect(moved.date).toBe('2026-12-27T17:00:00.000Z')
    const draft = await save(created.id, { date: picked('2027-01-03') }, { draft: true })
    expect(draft.date).toBe('2027-01-03T17:00:00.000Z')
    // Publishing the draft as it stands keeps it
    const published = await save(created.id, { _status: 'published' })
    expect(published.date).toBe('2027-01-03T17:00:00.000Z')
  })

  it('leaves the time stored while neither the day nor the service changes', async () => {
    // 11:30 on Sunday, June 2, 2024, as a sermon timed by hand before
    const odd = '2024-06-02T15:30:00.000Z'
    const created = await sermon(
      { title: 'Timed By Hand', date: odd, service: 'morning' },
      { as: { ...context, [KEEP_SERMON_TIME]: true } },
    )
    expect(created.date).toBe(odd)

    expect((await save(created.id, { title: 'Retitled' })).date).toBe(odd)
    expect((await edit(created.id, { description: 'Only words' })).date).toBe(odd)
    expect((await save(created.id, { title: 'A Draft' }, { draft: true })).date).toBe(odd)
    // The same day picked again comes as noon UTC
    expect((await save(created.id, { date: picked('2024-06-02') })).date).toBe(odd)
    expect((await edit(created.id, { date: '2024-06-02', service: 'morning' })).date).toBe(odd)

    // A new service sets it
    expect((await save(created.id, { service: 'evening' })).date).toBe('2024-06-02T22:00:00.000Z')
  })

  it('still turns away a cleared date', async () => {
    const created = await sermon({ title: 'Cleared', date: picked('2026-12-06'), service: 'other' })
    await expect(save(created.id, { date: null as unknown as string })).rejects.toMatchObject({
      data: { errors: [expect.objectContaining({ path: 'date' })] },
    })
    expect((await payload.findByID({ collection: 'sermons', id: created.id })).date).toBe(
      '2026-12-06T17:00:00.000Z',
    )
  })

  it('keeps the import’s times, a minute apart where it has several for one service', async () => {
    const second = '2020-08-16T15:01:00.000Z'
    const imported = await sermon(
      { title: 'Imported', date: second, service: 'morning', legacyId: 9001 },
      { as: importContext() },
    )
    expect(imported.date).toBe(second)
    const third = '2020-08-16T15:02:00.000Z'
    expect((await edit(imported.id, { date: third }, { as: importContext() })).date).toBe(third)
    // An editor's save that changes neither keeps it too
    expect((await save(imported.id, { title: 'Imported, Retitled' })).date).toBe(third)
  })

  it('brings back an earlier version’s day at its service’s time when it’s restored', async () => {
    const created = await sermon({
      title: 'Restored',
      date: picked('2026-11-08'),
      service: 'evening',
    })
    expect(created.date).toBe('2026-11-08T23:00:00.000Z')
    await save(created.id, { date: picked('2026-11-15'), service: 'sunday-school' })

    const { docs } = await payload.findVersions({
      collection: 'sermons',
      where: {
        and: [
          { parent: { equals: created.id } },
          { 'version.date': { equals: '2026-11-08T23:00:00.000Z' } },
        ],
      },
      depth: 0,
    })
    expect(docs).toHaveLength(1)
    await payload.restoreVersion({ collection: 'sermons', id: docs[0].id, context })
    const restored = await payload.findByID({ collection: 'sermons', id: created.id })
    expect(restored).toMatchObject({ date: '2026-11-08T23:00:00.000Z', service: 'evening' })
  })
})
