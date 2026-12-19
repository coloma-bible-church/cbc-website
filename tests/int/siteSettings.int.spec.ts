// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import { PhotoRows } from '@/blocks/PhotoRows/config'
import type { User } from '@/payload-types'
import { SiteSettings } from '@/SiteSettings/config'
import {
  addressLines,
  formatAddress,
  formatTime,
  mapsUrl,
  parseTime,
  serviceShortName,
  telHref,
} from '@/SiteSettings/format'
import { startTestPayload } from '../helpers/testPayload'

// A no-break space before am or pm, so a line never ends between a time and its am or pm
const nbsp = (time: string) => time.replace(' ', '\u00a0')

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('service times', () => {
  it('read however an editor types them', () => {
    for (const [typed, shown] of [
      ['9:45 am', '9:45 am'],
      ['9:45am', '9:45 am'],
      ['9:45 AM', '9:45 am'],
      ['9.45 a.m.', '9:45 am'],
      ['11 am', '11:00 am'],
      ['6pm', '6:00 pm'],
      ['6:30 p.m.', '6:30 pm'],
      ['12 pm', '12:00 pm'],
      ['12:15 am', '12:15 am'],
      ['noon', '12:00 pm'],
      ['18:30', '6:30 pm'],
      ['  7:05   PM ', '7:05 pm'],
    ]) {
      expect(formatTime(typed), typed).toBe(nbsp(shown))
    }
    expect(formatTime('6:30 pm')).toBe('6:30\u00a0pm')
    // As the site shows it, say pasted back from a page
    expect(formatTime('6:30\u00a0pm')).toBe('6:30\u00a0pm')
  })

  it("aren't anything else", () => {
    for (const typed of ['13 pm', '0 am', '9:60 am', '25:00', 'evening', '9', '', '9:45 xm']) {
      expect(parseTime(typed), typed).toBeNull()
    }
    // Shown as typed, should one ever get past the check
    expect(formatTime('evening')).toBe('evening')
  })
})

describe('short names', () => {
  it('are for small spaces, and the name stands in for one left empty', () => {
    expect(serviceShortName({ name: 'Sunday Morning Worship', shortName: 'Sun. Morning' })).toBe(
      'Sun. Morning',
    )
    expect(serviceShortName({ name: 'Prayer Meeting' })).toBe('Prayer Meeting')
    // As the field's help says, whatever the service is called: the services saved before short
    // names existed got the defaults' from the migration that added them
    expect(serviceShortName({ name: 'Sunday Evening Worship', shortName: null })).toBe(
      'Sunday Evening Worship',
    )
    expect(serviceShortName({ name: 'Sunday Evening Worship', shortName: 'Evening' })).toBe(
      'Evening',
    )
    expect(serviceShortName({ name: ' Prayer Meeting ', shortName: '  ' })).toBe('Prayer Meeting')
    expect(serviceShortName({ name: null, shortName: null })).toBe('')
  })
})

describe('Site settings in the admin', () => {
  const field = (name: string) => {
    const found = SiteSettings.fields.find((f) => 'name' in f && f.name === name)
    return String((found?.admin as { description?: string } | undefined)?.description)
  }
  const EVENTS =
    'The Events pages’ Every week box comes from the church’s Google Calendar, so change a time ' +
    'or name there too.'

  it('says the Events pages’ weekly services are changed in Google Calendar too', () => {
    expect(field('serviceTimes')).toContain(EVENTS)
  })

  // The service times come from the church's Google Calendar (src/google/weeklyServices.ts)
  it('says what it holds, and that the service times aren’t here', () => {
    expect(SiteSettings.admin?.description).toBe(
      'The church’s address, phone number and email address, which the footer on every page and ' +
        'the Contact page show. Service times aren’t here: they come from the church’s Google ' +
        'Calendar (see About page > Services). Saving changes the website at once.',
    )
  })

  // Site settings has no drafts
  it('says a save goes live at once', () => {
    expect(SiteSettings.versions).toBeUndefined()
    expect(String(SiteSettings.admin?.description)).toMatch(/Saving changes the website at once\.$/)
  })

  it('says renaming a service renames it on the About page, unless that gives its own name', () => {
    expect(field('serviceTimes')).toContain(
      'renaming one here renames it on the About page too, unless the About page gives it its ' +
        'own name',
    )
  })

  // A service's time is kept here, once; a Photo rows block in Pages points here rather than
  // inviting it typed again
  it('is where the Photo rows block sends an editor for a service’s time', () => {
    const rows = PhotoRows.fields.find((f) => 'name' in f && f.name === 'rows')
    const detail =
      rows && 'fields' in rows ? rows.fields.find((f) => 'name' in f && f.name === 'detail') : null
    const help = String((detail?.admin as { description?: string } | undefined)?.description)
    expect(help).toContain('For a regular service, use its time from Site settings')
    expect(help).not.toMatch(/9:45/)
  })

  // The maps are Google's embed of where the church is today (src/components/ChurchMap)
  it('says the maps don’t move with the address', () => {
    expect(field('address')).toContain(
      'The maps don’t move with it: if the church moves, ask the webmaster to remake them.',
    )
  })
})

describe('the address and phone number', () => {
  it('make the lines, the map link and the number to call', () => {
    const address = { street: ' 211 Wilson St ', city: 'Coloma', state: 'MI', zip: '49038' }
    expect(addressLines(address)).toEqual(['211 Wilson St', 'Coloma, MI 49038'])
    expect(formatAddress(address)).toBe('211 Wilson St, Coloma, MI 49038')
    expect(mapsUrl(address)).toBe(
      'https://www.google.com/maps/search/?api=1&query=Coloma%20Bible%20Church%2C%20211%20Wilson%20St%2C%20Coloma%2C%20MI%2049038',
    )
    expect(addressLines({ city: 'Coloma', state: 'MI' })).toEqual(['Coloma, MI'])
    expect(mapsUrl({})).toBeNull()

    expect(telHref('(269) 468-3411')).toBe('tel:+12694683411')
    expect(telHref('1-269-468-3411')).toBe('tel:+12694683411')
    expect(telHref('468-3411')).toBeNull()
  })
})

describe('the Site settings global', () => {
  let payload: Payload
  let stop: () => Promise<void>
  let editor: User

  beforeAll(async () => {
    ;({ payload, stop } = await startTestPayload('site-settings'))
    // The first account is an admin; the editor is the second, with the Pages role
    await payload.create({
      collection: 'users',
      data: { email: 'admin@example.test', password: 'settings-test', name: 'Ada Admin' },
    })
    editor = await payload.create({
      collection: 'users',
      data: {
        email: 'editor@example.test',
        password: 'settings-test',
        name: 'Ed Editor',
        roles: ['pages'],
      },
    })
  })

  afterAll(async () => {
    await stop?.()
  })

  const asEditor = () => ({ user: editor, overrideAccess: false }) as const
  const quiet = () => ({ disableRevalidate: true })

  it("has the church's facts on a new site, for anyone to read", async () => {
    const settings = await payload.findGlobal({ slug: 'site-settings', overrideAccess: false })
    expect(
      settings.serviceTimes?.map(({ name, day, time }) => [name, day, formatTime(time)]),
    ).toEqual([
      ['Sunday School', 'sunday', nbsp('9:45 am')],
      ['Sunday Morning Worship', 'sunday', nbsp('11:00 am')],
      ['Sunday Evening Worship', 'sunday', nbsp('6:00 pm')],
      ['Wednesday Evening Bible Study and Prayer Meeting', 'wednesday', nbsp('6:30 pm')],
    ])
    expect(settings.address).toMatchObject({
      street: '211 Wilson St',
      city: 'Coloma',
      state: 'MI',
      zip: '49038',
    })
    expect(settings.phone).toBe('(269) 468-3411')
    expect(settings.email).toBe('info@colomabible.org')
    // For the top of the home page
    expect(settings.serviceTimes?.map(serviceShortName)).toEqual([
      'Sunday School',
      'Sun. Morning',
      'Sun. Evening',
      'Wed. Evening',
    ])
  })

  it('turns down what the site could not show, saying how to write it', async () => {
    const save = (data: Record<string, unknown>) =>
      payload.updateGlobal({ slug: 'site-settings', data, context: quiet(), ...asEditor() })

    await expect(
      save({ serviceTimes: [{ name: 'Prayer', day: 'wednesday', time: 'after supper' }] }),
    ).rejects.toThrow(/Time/)
    await expect(save({ phone: '468-3411' })).rejects.toThrow(/Phone number/)
    await expect(
      save({
        address: { street: '211 Wilson St', city: 'Coloma', state: 'Michigan', zip: '49038' },
      }),
    ).rejects.toThrow(/State/)
    await expect(
      save({ address: { street: '211 Wilson St', city: 'Coloma', state: 'MI', zip: '490' } }),
    ).rejects.toThrow(/ZIP code/)
    await expect(save({ email: 'not an address' })).rejects.toThrow(/Email address/)
    await expect(
      save({ serviceTimes: [{ name: '', day: 'sunday', time: '9:45 am' }] }),
    ).rejects.toThrow(/Name/)
    await expect(
      save({
        serviceTimes: [
          {
            name: 'Sunday Morning Worship',
            shortName: 'Sunday Morning Worship Service',
            day: 'sunday',
            time: '11 am',
          },
        ],
      }),
    ).rejects.toThrow(/Short name/)
  })

  it('keeps the state in capitals, however it was typed', async () => {
    const saved = await payload.updateGlobal({
      slug: 'site-settings',
      data: { address: { street: '211 Wilson St', city: 'Coloma', state: ' mi ', zip: '49038' } },
      context: quiet(),
      ...asEditor(),
    })
    expect(saved.address?.state).toBe('MI')
  })

  it('keeps what an editor saves, and records it in the activity log', async () => {
    await payload.updateGlobal({
      slug: 'site-settings',
      data: {
        serviceTimes: [
          { name: 'Sunday Morning Worship', day: 'sunday', time: '10:30am' },
          { name: 'Prayer Meeting', day: 'wednesday', time: '7 pm' },
        ],
        phone: '269.468.3411',
        email: '',
      },
      context: quiet(),
      ...asEditor(),
    })

    const settings = await payload.findGlobal({ slug: 'site-settings', overrideAccess: false })
    // As typed: the site shows it in its own way (formatTime). A short name is optional.
    expect(settings.serviceTimes?.map(({ name, time }) => [name, time])).toEqual([
      ['Sunday Morning Worship', '10:30am'],
      ['Prayer Meeting', '7 pm'],
    ])
    expect(settings.serviceTimes?.map((service) => service.shortName ?? null)).toEqual([null, null])
    expect(settings.phone).toBe('269.468.3411')
    expect(telHref(settings.phone)).toBe('tel:+12694683411')
    // Cleared on purpose, so not filled back in
    expect(settings.email || null).toBeNull()
    // Left as it was
    expect(settings.address?.street).toBe('211 Wilson St')

    const { docs } = await payload.find({
      collection: 'activity',
      where: { itemType: { equals: 'site-settings' } },
      sort: '-createdAt',
      limit: 1,
    })
    expect(docs[0]).toMatchObject({
      action: 'updated',
      itemType: 'site-settings',
      title: 'Site settings',
      who: 'Ed Editor (editor@example.test)',
    })
  })

  it('can be changed only by someone signed in', async () => {
    await expect(
      payload.updateGlobal({
        slug: 'site-settings',
        data: { phone: '(269) 555-0100' },
        overrideAccess: false,
        context: quiet(),
      }),
    ).rejects.toThrow()
  })
})
