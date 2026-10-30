import { SERVICES, type Service } from '@/sermons/services'

/** "11:00 AM", "6:30 PM", from a 24-hour "HH:MM" */
export function formatTime(time: string): string {
  const [hours, minutes] = time.split(':').map(Number)
  const suffix = hours < 12 ? 'AM' : 'PM'
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${suffix}`
}

const sermonTime = (service: Service) => SERVICES.find(({ value }) => value === service)!.time

export type WeeklyService = {
  name: string
  day: 'Sunday' | 'Wednesday'
  /** The sermon recordings it has, if any */
  service?: Service
  /** 24-hour "HH:MM" */
  time: string
}

// The services held every week, which the bulletin's side column lists. The Sunday times are the
// ones sermon recordings are filed under; the Wednesday service has no recordings of its own.
export const WEEKLY_SERVICES: readonly WeeklyService[] = [
  {
    name: 'Sunday School',
    day: 'Sunday',
    service: 'sunday-school',
    time: sermonTime('sunday-school'),
  },
  { name: 'Morning Worship', day: 'Sunday', service: 'morning', time: sermonTime('morning') },
  { name: 'Evening Service', day: 'Sunday', service: 'evening', time: sermonTime('evening') },
  { name: 'Wednesday Service', day: 'Wednesday', time: '18:30' },
]

/**
 * The time a bulletin shows for one of its services: the one the editor typed or, when that's
 * empty, the usual time of the service its sermons are filed under. "Other" has no usual time.
 */
export function serviceTime({
  time,
  service,
}: {
  time?: string | null
  service?: string | null
}): string | undefined {
  if (time?.trim()) return time.trim()
  if (!service || service === 'other') return undefined
  const usual = SERVICES.find(({ value }) => value === service)?.time
  return usual && formatTime(usual)
}

/** Whether a line of a service's order is its sermon ("Sermon", "Sermon:"), which links to it */
export const isSermonLine = (label: string) => /^\s*sermon\b/i.test(label)
