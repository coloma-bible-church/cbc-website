import { describe, expect, it } from 'vitest'

import {
  churchStructuredData,
  homeDescription,
  jsonLd,
  serviceSummary,
} from '@/HomePage/structuredData'
import { DEFAULT_ADDRESS, DEFAULT_EMAIL, DEFAULT_SERVICE_TIMES } from '@/SiteSettings/format'

const settings = {
  serviceTimes: DEFAULT_SERVICE_TIMES,
  address: DEFAULT_ADDRESS,
  phone: '(269) 468-3411',
  email: DEFAULT_EMAIL,
}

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
    expect(homeDescription(settings)).toBe(
      'Coloma Bible Church, 211 Wilson St, Coloma, MI. Sundays 9:45 am, 11:00 am and 6:00 pm; ' +
        'Wednesdays 6:30 pm.',
    )
  })

  it('lists the days from Sunday, whatever order the services are in', () => {
    expect(
      serviceSummary([
        { day: 'wednesday', time: '18:30' },
        { day: 'sunday', time: '11am' },
        { day: 'saturday', time: '' },
      ]),
    ).toBe('Sundays 11:00\u00a0am; Wednesdays 6:30\u00a0pm')
  })

  it('still says something without an address or services', () => {
    expect(homeDescription({})).toBe('Coloma Bible Church in Coloma, Michigan.')
    expect(homeDescription({ serviceTimes: [{ day: 'sunday', time: '9:45 am' }] })).toBe(
      'Coloma Bible Church. Sundays 9:45 am.',
    )
  })

  it('is at most 160 characters', () => {
    const many = Array.from({ length: 12 }, (_, index) => ({
      day: 'sunday',
      time: `${(index % 12) + 1}:15 pm`,
    }))
    const text = homeDescription({ ...settings, serviceTimes: many })
    expect(text.length).toBeLessThanOrEqual(160)
    expect(text.endsWith('…')).toBe(true)
  })
})
