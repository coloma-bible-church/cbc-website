import type { Metadata } from 'next'

import React from 'react'

import { BrowseByMonth, UpcomingEvents } from '@/components/Events/EventList'
import { SubscribeLinks } from '@/components/Events/SubscribeLinks'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { sermonMetadata } from '@/components/Sermons/format'

// Read from Google when asked (and cached for 15 minutes), never while the site is built
export const dynamic = 'force-dynamic'

export default function EventsPage() {
  return (
    <>
      <Hero compact heading="Events" innerClassName="mx-auto w-full max-w-[48rem]">
        <p>What’s coming up at Coloma Bible Church. All times are Eastern.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
          <BrowseByMonth />
          <SubscribeLinks className="mt-4" />
          <UpcomingEvents className="mt-10" />
        </div>
      </Section>
    </>
  )
}

export const metadata: Metadata = sermonMetadata({
  title: 'Events',
  description: 'See what is coming up at Coloma Bible Church.',
  path: '/events',
})
