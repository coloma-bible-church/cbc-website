import type { Metadata } from 'next'

import React from 'react'

import { UpcomingEvents } from '@/components/Events/EventList'
import { sermonMetadata } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'

// Read from Google when asked (and cached for 15 minutes), never while the site is built
export const dynamic = 'force-dynamic'

export default function EventsPage() {
  return (
    <div className="pt-24 pb-24">
      <HeaderTheme />
      <div className="container">
        <div className="prose dark:prose-invert max-w-none mb-8">
          <h1>Events</h1>
          <p>What is coming up at Coloma Bible Church. All times are Eastern.</p>
        </div>
        <UpcomingEvents />
      </div>
    </div>
  )
}

export const metadata: Metadata = sermonMetadata({
  title: 'Events',
  description: 'See what is coming up at Coloma Bible Church.',
  path: '/events',
})
