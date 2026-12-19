// Each of the About page's services describes one of Site settings' services, which it picks by the
// service's row id, so renaming a service in Site settings keeps the link. The page shows that
// service's day and time, so they're only ever changed in Site settings, and its name, unless the
// row gives one of its own. Only Payload's types are imported, so the admin's components in the
// browser use the words too; loadSiteServices and validateService run on the server.
import type { PayloadRequest, TextFieldSingleValidation } from 'payload'

import type { SiteSetting } from '@/payload-types'
import { serviceWhen } from '@/SiteSettings/format'

/** One of Site settings' services, as an About row picks it: "Sunday, 9:45 am" is its `when` */
export type SiteService = { id: string; name: string; when: string }

/** Site settings' services in their order, each with its id */
export function siteServicesOf(
  settings: Pick<Partial<SiteSetting>, 'serviceTimes'> | null | undefined,
): SiteService[] {
  return (settings?.serviceTimes ?? []).flatMap((service) => {
    const name = service.name?.trim()
    return service.id && name ? [{ id: service.id, name, when: serviceWhen(service) }] : []
  })
}

/** The service a row picked, if Site settings still has it */
export const findSiteService = (services: SiteService[], id: string | null | undefined) =>
  id ? services.find((service) => service.id === id) : undefined

/** "Sunday School (Sunday, 9:45 am)", in the list a row picks from */
export const serviceOption = ({ name, when }: SiteService) => (when ? `${name} (${when})` : name)

/**
 * A row's service as the admin names it, in the list and when comparing versions: its option, or
 * that it's gone from Site settings, rather than its id; nothing if none was picked
 */
export function serviceChoice(services: SiteService[], id: string | null | undefined): string {
  if (!id) return ''
  const service = findSiteService(services, id)
  return service ? serviceOption(service) : 'A service no longer in Site settings'
}

export const SERVICE_ERRORS = {
  none: 'Pick the service this row is about, from the services in Site settings.',
  gone: 'This service is no longer in Site settings. Pick one from the list.',
}

/** What the row's service gives the page, under the list in the admin */
export function serviceNote(services: SiteService[], id: string | null | undefined): string {
  const service = findSiteService(services, id)
  if (service) {
    return `Time on the site: ${service.when}, from Site settings. To change it, change the service there.`
  }
  if (!services.length) {
    return 'Site settings has no services yet. Add them there (in the left menu), then pick one here.'
  }
  if (id) {
    return 'This row’s service is no longer in Site settings, so the page shows no time for it, and leaves the row out if it has no name of its own. Pick one from the list.'
  }
  return 'Pick the service this row is about. The page shows its day and time from Site settings.'
}

/**
 * "Sunday School: Sunday, 9:45 am", the row's label in the admin: its own name, else its service's,
 * as the page shows it; `number` counts from 1
 */
export function serviceRowLabel(
  row: { name?: string | null; service?: string | null } | undefined,
  services: SiteService[],
  number?: number,
): string {
  const service = findSiteService(services, row?.service)
  const name = row?.name?.trim() || service?.name || `Service${number ? ` ${number}` : ''}`
  return service ? `${name}: ${service.when}` : `${name}: no time, pick its service`
}

// Each request reads Site settings once, however many rows check or label themselves
const loaded = new WeakMap<PayloadRequest, Promise<SiteService[]>>()

/** Site settings' services, on the server */
export function loadSiteServices(req: PayloadRequest): Promise<SiteService[]> {
  let services = loaded.get(req)
  if (!services) {
    services = req.payload
      .findGlobal({ slug: 'site-settings', depth: 0, req })
      .then((settings) => siteServicesOf(settings))
    loaded.set(req, services)
  }
  return services
}

/** Turns down a row with no service, or one Site settings no longer has, saying what to do */
export const validateService: TextFieldSingleValidation = async (value, { req }) => {
  if (!value) return SERVICE_ERRORS.none
  if (!findSiteService(await loadSiteServices(req), value)) return SERVICE_ERRORS.gone
  return true
}
