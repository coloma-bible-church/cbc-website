import type { Metadata } from 'next'

import React from 'react'

import { BrowseByMonth, UpcomingEvents } from '@/components/Events/EventList'
import { SubscribeLinks } from '@/components/Events/SubscribeLinks'
import { InnerPage } from '@/components/InnerPage'
import { EVENTS_PATH } from '@/events/month'
import { pageMetadata } from '@/utilities/pageMetadata'

// Read from Google when asked (and cached for 15 minutes), never while the site is built
export const dynamic = 'force-dynamic'

export default function EventsPage() {
  return (
    <InnerPage
      intro={<p>What’s coming up at Coloma Bible Church. All times are Eastern.</p>}
      title="Events"
      width="narrow"
    >
      <BrowseByMonth />
      <SubscribeLinks className="mt-4" />
      <UpcomingEvents className="mt-10" />
    </InnerPage>
  )
}

export const metadata: Metadata = pageMetadata({
  title: 'Events',
  description: 'See what is coming up at Coloma Bible Church.',
  path: EVENTS_PATH,
})
