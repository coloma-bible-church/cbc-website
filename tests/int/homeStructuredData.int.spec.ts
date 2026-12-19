import { describe, expect, it } from 'vitest'

import type { WeeklyService } from '@/events/arrange'
import {
  churchStructuredData,
  homeDescription,
  jsonLd,
  serviceSummary,
} from '@/HomePage/structuredData'
import { DEFAULT_ADDRESS, DEFAULT_EMAIL } from '@/SiteSettings/format'

const settings = {
  address: DEFAULT_ADDRESS,
  phone: '(269) 468-3411',
  email: DEFAULT_EMAIL,
}

const service = (title: string, weekday: number, time: string | null) =>
  ({ title, weekday, time }) as WeeklyService

// The church's services as the home page's Service Times lists them (getChurchServices): the About
// page's rows, in their order, with their days and times from the calendar
const SERVICES = [
  service('Sunday School', 0, '09:45'),
  service('Morning Worship', 0, '11:00'),
  service('Evening Worship', 0, '18:00'),
  service('Bible Study and Prayer Meeting', 3, '18:30'),
]

describe('the church for search engines', () => {
  it('is a schema.org Church with its address, phone number and email from Site settings', () => {
    expect(churchStructuredData(settings)).toEqual({
      '@context': 'https://schema.org',
      '@type': 'Church',
      name: 'Coloma Bible Church',
      url: expect.stringMatching(/^https?:\/\/[^/]+\/$/),
      address: {
        '@type': 'PostalAddress',
        streetAddress: '211 Wilson St',
        addressLocality: 'Coloma',
        addressRegion: 'MI',
        postalCode: '49038',
        addressCountry: 'US',
      },
      telephone: '+12694683411',
      email: 'info@colomabible.org',
    })
  })

  it('leaves out what Site settings does not have', () => {
    const data = churchStructuredData({ phone: 'call us', email: ' ' })
    expect(data).not.toHaveProperty('address')
    expect(data).not.toHaveProperty('telephone')
    expect(data).not.toHaveProperty('email')
    expect(data.name).toBe('Coloma Bible Church')
  })

  it('escapes "<", so an address cannot end the script early', () => {
    const json = jsonLd(
      churchStructuredData({ address: { street: '</script><script>alert(1)</script>' } }),
    )
    expect(json).not.toContain('<')
    expect(JSON.parse(json).address.streetAddress).toBe('</script><script>alert(1)</script>')
  })
})

describe('the home page description', () => {
  it('names the church, where it is and its services, by day', () => {
    // With plain spaces, though the times on pages have a no-break space before am or pm
    expect(homeDescription(settings, SERVICES)).toBe(
      'Coloma Bible Church, 211 Wilson St, Coloma, MI. Sundays 9:45 am, 11:00 am and 6:00 pm; ' +
        'Wednesdays 6:30 pm.',
    )
  })

  it('lists the days from Sunday and the times from the earliest, whatever order the rows are in', () => {
    expect(
      serviceSummary([
        service('Bible Study and Prayer Meeting', 3, '18:30'),
        service('Evening Worship', 0, '18:00'),
        service('Sunday School', 0, '09:45'),
        // Each time once, and an all-day service has none to give
        service('Nursery', 0, '09:45'),
        service('Fasting', 6, null),
      ]),
    ).toBe('Sundays 9:45\u00a0am and 6:00\u00a0pm; Wednesdays 6:30\u00a0pm')
  })

  it('leaves the times out when there are none, as when the calendar was never read', () => {
    expect(homeDescription(settings, [])).toBe('Coloma Bible Church, 211 Wilson St, Coloma, MI.')
    expect(homeDescription(settings)).toBe('Coloma Bible Church, 211 Wilson St, Coloma, MI.')
  })

  it('still says something without an address or services', () => {
    expect(homeDescription({})).toBe('Coloma Bible Church in Coloma, Michigan.')
    expect(homeDescription({}, [service('Sunday School', 0, '09:45')])).toBe(
      'Coloma Bible Church. Sundays 9:45 am.',
    )
  })

  it('is at most 160 characters', () => {
    const many = Array.from({ length: 12 }, (_, index) =>
      service(`Service ${index}`, index % 7, `${String(index + 8).padStart(2, '0')}:15`),
    )
    const text = homeDescription(settings, many)
    expect(text.length).toBeLessThanOrEqual(160)
    expect(text.endsWith('…')).toBe(true)
  })
})
