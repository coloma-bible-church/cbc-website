import { SERVICES } from '@/sermons/services'
import { fullDate, longDate } from '@/utilities/churchTime'

/** "October 26, 2026", on the church's calendar */
export const formatSermonDate = (date: string | Date) => longDate(date)

/** "Sunday, October 26, 2026", on the church's calendar */
export const formatSermonDay = (date: string | Date) => fullDate(date)

/** "Morning worship", "Other": a service's name, for its own page */
export const serviceName = (service?: string | null) =>
  SERVICES.find(({ value }) => value === service)?.label

/** "Morning worship"; nothing for "Other", which says nothing useful in a list */
export const serviceLabel = (service?: string | null) =>
  service === 'other' ? undefined : serviceName(service)

// Not only for sermons, so in src/utilities/format.ts. They stay here too, for the files that still
// import them from here.
export { formatFileSize, summarize } from '@/utilities/format'
