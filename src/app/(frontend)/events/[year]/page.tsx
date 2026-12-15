import type { Metadata } from 'next'

import Link from 'next/link'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { CALENDAR_UNAVAILABLE } from '@/components/Events/EventList'
import { PeriodNav } from '@/components/Events/PeriodNav'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { sermonMetadata } from '@/components/Sermons/format'
import { monthLabel } from '@/events/group'
import { EVENTS_PATH, eventsMonthPath, eventsYearPath, monthKey, parseYear } from '@/events/month'
import { getEventYears, getMonthEvents } from '@/google/monthEvents'

// Read from Google when asked (and cached), never while the site is built
export const dynamic = 'force-dynamic'

type Args = { params: Promise<{ year: string }> }

// The page and its metadata share one check of the address: a year the calendar covers
const findYear = cache(async (value: string) => {
  const years = await getEventYears()
  const year = parseYear(value, years)
  return year ? { year, years } : undefined
})

const count = (n: number) => (n ? `${n} ${n === 1 ? 'event' : 'events'}` : 'No events')

/** A year's twelve months, each with how many events it has besides the weekly services */
export default async function EventsYearPage({ params }: Args) {
  const found = await findYear((await params).year)
  if (!found) notFound()
  const { year, years } = found
  const months = Array.from({ length: 12 }, (_, index) => monthKey(year, index + 1))
  const arranged = await Promise.all(months.map((key) => getMonthEvents(key)))
  const yearLink = (other: number) =>
    other >= years.first && other <= years.last
      ? { href: eventsYearPath(other), label: String(other) }
      : undefined

  return (
    <>
      <Hero
        compact
        eyebrow={
          <nav aria-label="Breadcrumb">
            <Link className="hover:underline" href={EVENTS_PATH}>
              Events
            </Link>
          </nav>
        }
        heading={String(year)}
        innerClassName="mx-auto w-full max-w-[48rem]"
      >
        <p>Each month’s events, besides the weekly services.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
          <PeriodNav label="Years" next={yearLink(year + 1)} previous={yearLink(year - 1)} />
          {arranged.some((month) => !month) && (
            <p className="mt-8" role="status">
              {CALENDAR_UNAVAILABLE}
            </p>
          )}
          <ul className="mt-10 grid gap-x-6 gap-y-8 sm:grid-cols-2 md:grid-cols-3">
            {months.map((key, index) => {
              const events = arranged[index]?.events
              return (
                <li key={key}>
                  <h2 className="text-xl font-semibold leading-snug md:text-[1.375rem]">
                    <Link className="hover:underline" href={eventsMonthPath(key)}>
                      {monthLabel(key).split(' ')[0]}
                    </Link>
                  </h2>
                  {events && (
                    <p className="mt-1 text-sm text-navy/75">
                      {count(events.filter((event) => !event.canceled).length)}
                    </p>
                  )}
                </li>
              )
            })}
          </ul>
        </div>
      </Section>
    </>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const found = await findYear((await params).year)
  if (!found) return {}
  return sermonMetadata({
    title: `Events, ${found.year}`,
    description: `The events at Coloma Bible Church in ${found.year}, month by month.`,
    path: eventsYearPath(found.year),
  })
}
