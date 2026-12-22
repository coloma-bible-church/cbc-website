// @vitest-environment node
import type { Payload } from 'payload'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'

import type { User } from '@/payload-types'
import { SiteSettings } from '@/SiteSettings/config'
import { addressLines, formatAddress, mapsUrl, telHref } from '@/SiteSettings/format'
import { startTestPayload } from '../helpers/testPayload'

// Saving asks Next.js to refresh pages, and Next.js isn't running here
vi.mock('next/cache', () => ({
  unstable_cache: (fn: unknown) => fn,
  revalidatePath: vi.fn(),
  revalidateTag: vi.fn(),
}))

describe('Site settings in the admin', () => {
  const field = (name: string) => {
    const found = SiteSettings.fields.find((f) => 'name' in f && f.name === name)
    return String((found?.admin as { description?: string } | undefined)?.description)
  }
  // The service times come from the church's Google Calendar (src/google/weeklyServices.ts)
  it('says what it holds, and that the service times aren’t here', () => {
    expect(SiteSettings.admin?.description).toBe(
      'The church’s address and phone number, shown at the bottom of every page and on the ' +
        'Contact page, and its email address, shown on the Contact page. Service times aren’t ' +
        'here: they come from the church’s Google Calendar (see About page > Services). Saving ' +
        'changes the website at once.',
    )
  })

  // Site settings has no drafts
  it('says a save goes live at once', () => {
    expect(SiteSettings.versions).toBeUndefined()
    expect(String(SiteSettings.admin?.description)).toMatch(/Saving changes the website at once\.$/)
  })

  // They come from the church's Google Calendar now, and their old table is gone from the database
  // (src/migrations/20261219_232234_drop_leftover_columns.ts)
  it('no longer has service times', () => {
    expect(SiteSettings.fields.map((f) => ('name' in f ? f.name : f.type))).toEqual([
      'address',
      'row',
      'contactFormRecipient',
    ])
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
    expect(settings).not.toHaveProperty('serviceTimes')
    expect(settings.address).toMatchObject({
      street: '211 Wilson St',
      city: 'Coloma',
      state: 'MI',
      zip: '49038',
    })
    expect(settings.phone).toBe('(269) 468-3411')
    expect(settings.email).toBe('info@colomabible.org')
  })

  it('turns down what the site could not show, saying how to write it', async () => {
    const save = (data: Record<string, unknown>) =>
      payload.updateGlobal({ slug: 'site-settings', data, context: quiet(), ...asEditor() })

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
        phone: '269.468.3411',
        email: '',
      },
      context: quiet(),
      ...asEditor(),
    })

    const settings = await payload.findGlobal({ slug: 'site-settings', overrideAccess: false })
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
