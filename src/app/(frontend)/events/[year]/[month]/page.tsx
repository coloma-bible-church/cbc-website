import type { Metadata } from 'next'

import Link from '@/components/Link'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { CALENDAR_UNAVAILABLE, DayList } from '@/components/Events/EventList'
import { MonthCalendar } from '@/components/Events/MonthCalendar'
import { PeriodNav } from '@/components/Events/PeriodNav'
import { SubscribeLinks } from '@/components/Events/SubscribeLinks'
import { WeeklyServices } from '@/components/Events/WeeklyServices'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { sermonMetadata } from '@/components/Sermons/format'
import { groupEventsByDay, monthLabel } from '@/events/group'
import {
  addMonths,
  EVENTS_PATH,
  eventsMonthPath,
  eventsYearPath,
  monthInRange,
  monthKey,
  monthSpan,
  parseMonth,
  parseYear,
} from '@/events/month'
import { getEventYears, getMonthEvents } from '@/google/monthEvents'
import { localDate } from '@/sermons/services'

// Read from Google when asked (and cached), never while the site is built
export const dynamic = 'force-dynamic'

type Args = { params: Promise<{ year: string; month: string }> }

// The page and its metadata share one check of the address: /events/2027/01, within the years the
// calendar covers, written the one way the site links to it
const findMonth = cache(async (year: string, month: string) => {
  const years = await getEventYears()
  const y = parseYear(year, years)
  const m = parseMonth(month)
  return y && m ? { key: monthKey(y, m), years } : undefined
})

export default async function EventsMonthPage({ params }: Args) {
  const { year, month } = await params
  const found = await findMonth(year, month)
  if (!found) notFound()
  const { key, years } = found
  const label = monthLabel(key)
  const monthName = label.split(' ')[0]
  const step = (months: number) => {
    const other = addMonths(key, months)
    return monthInRange(other, years)
      ? { href: eventsMonthPath(other), label: monthLabel(other) }
      : undefined
  }

  const arranged = await getMonthEvents(key)
  const days = arranged ? groupEventsByDay(arranged.events, key) : []
  // The page is the month, so its dates are written without the year
  const now = monthSpan(key).from

  return (
    <>
      <Hero
        compact
        eyebrow={
          <nav aria-label="Breadcrumb">
            <Link className="hover:underline" href={EVENTS_PATH}>
              Events
            </Link>
            <span aria-hidden="true"> / </span>
            <Link className="hover:underline" href={eventsYearPath(Number(key.slice(0, 4)))}>
              {key.slice(0, 4)}
            </Link>
          </nav>
        }
        heading={label}
        innerClassName="mx-auto w-full max-w-[48rem]"
      >
        <p>The church calendar for {label}. All times are Eastern.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
          <PeriodNav label="Months" next={step(1)} previous={step(-1)} />
          <SubscribeLinks className="mt-8" />

          {arranged ? (
            <>
              <div className="mt-10 flex flex-col gap-10 md:flex-row md:items-start">
                <MonthCalendar
                  className="shrink-0"
                  days={days}
                  month={key}
                  today={localDate(new Date())}
                />
                {arranged.weekly.length > 0 && (
                  <WeeklyServices
                    className="min-w-0 flex-1"
                    notMeeting={arranged.notMeeting}
                    now={now}
                    services={arranged.weekly}
                  />
                )}
              </div>

              <section aria-labelledby="month-events" className="mt-12">
                <h2 className="text-h3 font-semibold" id="month-events">
                  Events in {monthName}
                </h2>
                {days.length > 0 ? (
                  <DayList className="mt-2" days={days} now={now} />
                ) : (
                  <p className="mt-2">
                    There are no {arranged.weekly.length ? 'other ' : ''}events on the calendar in{' '}
                    {label}.
                  </p>
                )}
              </section>
            </>
          ) : (
            <p className="mt-10" role="status">
              {CALENDAR_UNAVAILABLE}
            </p>
          )}
        </div>
      </Section>
    </>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const { year, month } = await params
  const found = await findMonth(year, month)
  if (!found) return {}
  const label = monthLabel(found.key)
  // A month with nothing on the calendar is a thin page: left out of search results (its read is
  // cached, so asking again costs nothing). When the calendar can't be read, that proves nothing.
  const arranged = await getMonthEvents(found.key)
  return sermonMetadata({
    noindex: Boolean(arranged && !arranged.weekly.length && !arranged.events.length),
    title: `Events, ${label}`,
    description: `The weekly services and events at Coloma Bible Church in ${label}.`,
    path: eventsMonthPath(found.key),
  })
}
