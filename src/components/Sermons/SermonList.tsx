import Link from 'next/link'
import React, { Fragment } from 'react'

import type { SermonListItem } from '@/sermons/queries'
import { formatDuration, seriesPath, sermonPath, servicePath, speakerPath } from '@/sermons/urls'
import { cn } from '@/utilities/ui'
import { formatSermonDate, serviceLabel } from './format'

// Joins the parts of a line with a dot that screen readers skip
export const dotted = (parts: React.ReactNode[]) =>
  parts.filter(Boolean).map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <span aria-hidden="true"> · </span>}
      {part}
    </Fragment>
  ))

export const SermonList: React.FC<{
  className?: string
  /** The heading level of each sermon's title, one below the page's own heading */
  headingLevel?: 'h2' | 'h3'
  /** Leaves out what the whole page is already about */
  hide?: 'speaker' | 'series' | 'service'
  sermons: SermonListItem[]
}> = ({ className, headingLevel: Heading = 'h2', hide, sermons }) => (
  <ul className={cn('divide-y divide-border border-y border-border', className)}>
    {sermons.map((sermon) => {
      const speaker = hide !== 'speaker' && typeof sermon.speaker === 'object' && sermon.speaker
      const series = hide !== 'series' && typeof sermon.series === 'object' && sermon.series
      const audio = typeof sermon.audio === 'object' ? sermon.audio : undefined
      const service = hide !== 'service' ? sermon.service : undefined

      const when = dotted([
        <time key="date" dateTime={sermon.date}>
          {formatSermonDate(sermon.date)}
        </time>,
        // "Other" isn't shown, so it isn't linked either
        service && serviceLabel(service) && (
          <Link key="service" className="hover:underline" href={servicePath(service)}>
            {serviceLabel(service)}
          </Link>
        ),
        formatDuration(audio?.duration),
      ])
      const about = dotted([
        speaker && (
          <Link key="speaker" className="hover:underline" href={speakerPath(speaker)}>
            {speaker.name}
          </Link>
        ),
        series && (
          <Link key="series" className="hover:underline" href={seriesPath(series)}>
            {series.title}
          </Link>
        ),
        sermon.passageLabel,
      ])

      return (
        <li className="py-4" key={sermon.id}>
          <Heading className="text-lg font-semibold leading-snug">
            <Link className="hover:underline" href={sermonPath(sermon)}>
              {sermon.title}
            </Link>
          </Heading>
          <p className="mt-1 text-sm text-muted-foreground">{when}</p>
          {about.length > 0 && <p className="mt-1 text-sm">{about}</p>}
        </li>
      )
    })}
  </ul>
)
