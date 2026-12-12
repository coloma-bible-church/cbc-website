// What search engines read about the church from the home page: schema.org's Church, as JSON-LD,
// and the description under the church's name in search results. Both come from Site settings.
// No Payload here, so the tests can use it.
import { summarize } from '@/components/Sermons/format'
import {
  type Address,
  DAYS,
  formatTime,
  phoneDigits,
  type ServiceTime,
} from '@/SiteSettings/format'
import { getServerSideURL } from '@/utilities/getURL'
import { SITE_NAME } from '@/utilities/siteName'

/** What's read from Site settings */
type Settings = {
  serviceTimes?: ServiceTime[] | null
  address?: Address | null
  phone?: string | null
  email?: string | null
}

const clean = (text?: string | null) => text?.trim() || undefined

/**
 * The church as schema.org describes one: its name, address, phone number (as +12694683411) and
 * email address, leaving out whatever Site settings doesn't have
 */
export function churchStructuredData(settings: Settings | null | undefined) {
  const address = settings?.address
  const postal = {
    streetAddress: clean(address?.street),
    addressLocality: clean(address?.city),
    addressRegion: clean(address?.state),
    postalCode: clean(address?.zip),
  }
  const digits = phoneDigits(settings?.phone)
  const email = clean(settings?.email)
  return {
    '@context': 'https://schema.org',
    '@type': 'Church',
    name: SITE_NAME,
    url: `${getServerSideURL()}/`,
    ...(Object.values(postal).some(Boolean)
      ? { address: { '@type': 'PostalAddress', ...postal, addressCountry: 'US' } }
      : {}),
    ...(digits ? { telephone: `+1${digits}` } : {}),
    ...(email ? { email } : {}),
  }
}

/**
 * JSON for a <script type="application/ld+json"> in the page's HTML. "<" is escaped, so nothing an
 * editor types (say, "</script>" in the address) can end the script early.
 */
export const jsonLd = (data: unknown) => JSON.stringify(data).replace(/</g, '\\u003c')

/** "9:45 am, 11:00 am and 6:00 pm" */
const listOf = (items: string[]) =>
  items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : (items[0] ?? '')

/** "Sundays 9:45 am, 11:00 am and 6:00 pm; Wednesdays 6:30 pm", Sunday first */
export function serviceSummary(serviceTimes: Settings['serviceTimes']): string {
  return DAYS.flatMap(({ label, value }) => {
    const times = (serviceTimes ?? [])
      .filter((service) => service.day === value && clean(service.time))
      .map((service) => formatTime(service.time))
    return times.length ? [`${label}s ${listOf(times)}`] : []
  }).join('; ')
}

/**
 * What search results and shared links say about the home page when an editor hasn't written it:
 * "Coloma Bible Church, 211 Wilson St, Coloma, MI. Sundays 9:45 am, 11:00 am and 6:00 pm;
 * Wednesdays 6:30 pm." At most 160 characters.
 */
export function homeDescription(settings: Settings | null | undefined): string {
  const address = settings?.address
  const place = [SITE_NAME, clean(address?.street), clean(address?.city), clean(address?.state)]
    .filter(Boolean)
    .join(', ')
  const services = serviceSummary(settings?.serviceTimes)
  const text =
    place === SITE_NAME && !services
      ? `${SITE_NAME} in Coloma, Michigan.`
      : `${place}.${services ? ` ${services}.` : ''}`
  return summarize(text, 160)
}
