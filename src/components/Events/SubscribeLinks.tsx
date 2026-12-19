import React from 'react'

import { calendarId } from '@/google/config'
import { LinkRow } from './LinkRow'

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
    <LinkRow
      className={className}
      label="Subscribe to the calendar:"
      links={[
        { href: links.google, label: 'Add to Google Calendar' },
        { href: links.ical, label: 'Subscribe in Apple Calendar or Outlook' },
      ]}
    />
  )
}
