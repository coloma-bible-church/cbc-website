import React from 'react'

import { calendarId } from '@/google/config'
import { cn } from '@/utilities/ui'

/**
 * Where to follow the church's calendar in your own calendar app. Google's "add this calendar"
 * link names the calendar by its id in base64; Apple Calendar and Outlook subscribe to its public
 * iCal address (webcal:// opens the subscribe dialog). Both need the calendar to be public, with
 * all event details, which it is (docs/OPERATIONS.md, "Google").
 */
export function calendarSubscribeLinks(id: string) {
  const ical = `calendar.google.com/calendar/ical/${encodeURIComponent(id)}/public/basic.ics`
  return {
    google: `https://calendar.google.com/calendar/r?cid=${Buffer.from(id).toString('base64').replace(/=+$/, '')}`,
    ical: `webcal://${ical}`,
  }
}

/** The two links, or nothing when the site doesn't know the calendar */
export const SubscribeLinks: React.FC<{ className?: string }> = ({ className }) => {
  const id = calendarId()
  if (!id) return null
  const links = calendarSubscribeLinks(id)
  return (
    <div className={cn('flex flex-wrap items-center gap-x-6 gap-y-3 text-sm', className)}>
      <span className="font-semibold">Follow the calendar:</span>
      <a className="underline underline-offset-2 hover:no-underline" href={links.google}>
        Add to Google Calendar
      </a>
      <a className="underline underline-offset-2 hover:no-underline" href={links.ical}>
        Subscribe in Apple Calendar or Outlook
      </a>
    </div>
  )
}
