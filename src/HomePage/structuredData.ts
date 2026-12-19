// What search engines read about the church from the home page: schema.org's Church, as JSON-LD,
// and the description under the church's name in search results. Both come from Site settings,
// and the description also from the church's services (as the home page's Service Times lists
// them). No Payload here, so the tests can use it.
import type { WeeklyService } from '@/events/arrange'
import { type Address, phoneDigits } from '@/SiteSettings/format'
import { WEEKDAYS } from '@/utilities/churchTime'
import { formatTimeOfDay } from '@/utilities/clock'
import { summarize } from '@/utilities/format'
import { getServerSideURL } from '@/utilities/getURL'
import { SITE_NAME } from '@/utilities/siteName'

/** What's read from Site settings */
type Settings = {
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

/**
 * "Sundays 9:45 am, 11:00 am and 6:00 pm; Wednesdays 6:30 pm": the days from Sunday, each day's
 * times from the earliest, each once. An all-day service has no time to give, so it's left out.
 */
export function serviceSummary(
  services: readonly Pick<WeeklyService, 'weekday' | 'time'>[] | null | undefined,
): string {
  return WEEKDAYS.flatMap((day, weekday) => {
    const times = new Set(
      (services ?? []).flatMap((service) =>
        service.weekday === weekday && service.time ? [service.time] : [],
      ),
    )
    // "09:45" before "18:00": the times as the calendar gives them sort as text
    const written = [...times].sort().map(formatTimeOfDay)
    return written.length ? [`${day}s ${listOf(written)}`] : []
  }).join('; ')
}

/**
 * What search results and shared links say about the home page when an editor hasn't written it:
 * "Coloma Bible Church, 211 Wilson St, Coloma, MI. Sundays 9:45 am, 11:00 am and 6:00 pm;
 * Wednesdays 6:30 pm." The address is Site settings'; the times are the services' the home page's
 * Service Times lists (getChurchServices), and left out when there are none. At most 160
 * characters.
 */
export function homeDescription(
  settings: Settings | null | undefined,
  churchServices?: readonly Pick<WeeklyService, 'weekday' | 'time'>[] | null,
): string {
  const address = settings?.address
  const place = [SITE_NAME, clean(address?.street), clean(address?.city), clean(address?.state)]
    .filter(Boolean)
    .join(', ')
  const services = serviceSummary(churchServices)
  const text =
    place === SITE_NAME && !services
      ? `${SITE_NAME} in Coloma, Michigan.`
      : `${place}.${services ? ` ${services}.` : ''}`
  return summarize(text, 160)
}
