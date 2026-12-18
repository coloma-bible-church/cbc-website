import { ArrowDown } from 'lucide-react'
import Link from 'next/link'
import React, { Fragment } from 'react'

import type { SermonListItem } from '@/sermons/queries'
import {
  formatDuration,
  seriesPath,
  sermonAudioPath,
  sermonPath,
  servicePath,
  speakerPath,
} from '@/sermons/urls'
import { curlyQuotes } from '@/utilities/typography'
import { cn } from '@/utilities/ui'
import { formatSermonDay, serviceLabel } from './format'
import { SermonPlayButton } from './SermonPlayButton'

/**
 * Joins the parts of a line with a dot that screen readers skip. A narrow line breaks after a dot,
 * never before one, and never before the last part, so it can't end up alone on a line ("45 min").
 */
export const dotted = (parts: React.ReactNode[]) => {
  const shown = parts.filter(Boolean)
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && (
        <span aria-hidden="true">{index === shown.length - 1 ? '\u00a0·\u00a0' : '\u00a0· '}</span>
      )}
      {part}
    </Fragment>
  ))
}

/**
 * One sermon: a play button beside its title, speaker, when and what it's on, and a download link.
 * `featured` is the larger one on a navy band, as in "Latest Sermon".
 */
export const SermonCard: React.FC<{
  featured?: boolean
  /** The heading level of the title, one below the page's own heading */
  headingLevel?: 'h2' | 'h3'
  /** Leaves out what the whole page is already about */
  hide?: 'speaker' | 'series' | 'service'
  sermon: SermonListItem
}> = ({ featured, headingLevel: Heading = 'h3', hide, sermon }) => {
  const speaker = hide !== 'speaker' && typeof sermon.speaker === 'object' && sermon.speaker
  const series = hide !== 'series' && typeof sermon.series === 'object' && sermon.series
  const audio = typeof sermon.audio === 'object' ? sermon.audio : undefined
  const service = hide !== 'service' ? sermon.service : undefined
  const audioPath = audio ? sermonAudioPath(audio) : undefined
  const title = curlyQuotes(sermon.title)

  const when = dotted([
    <time className="whitespace-nowrap" key="date" dateTime={sermon.date}>
      {formatSermonDay(sermon.date)}
    </time>,
    // "Other" isn't shown, so it isn't linked either
    service && serviceLabel(service) && (
      <Link key="service" className="whitespace-nowrap hover:underline" href={servicePath(service)}>
        {serviceLabel(service)}
      </Link>
    ),
    audio?.duration ? (
      <span className="whitespace-nowrap" key="duration">
        {formatDuration(audio.duration)}
      </span>
    ) : undefined,
  ])
  const about = dotted([
    sermon.passageLabel,
    series && (
      <Link key="series" className="hover:underline" href={seriesPath(series)}>
        {curlyQuotes(series.title)}
      </Link>
    ),
  ])

  return (
    <div className={cn('flex items-start gap-4 md:gap-5', featured && 'text-left')}>
      <SermonPlayButton href={sermonPath(sermon)} src={audioPath} title={title} />
      <div className="min-w-0">
        {/* In the lists, Manrope, as the Watch frame draws them; the featured one keeps the
            headings' Poppins */}
        <Heading
          className={cn(
            // text-pretty: a long title doesn't leave one word alone on its last line
            'text-xl font-semibold leading-snug text-pretty [overflow-wrap:anywhere]',
            !featured && 'font-sans',
          )}
        >
          <Link className="hover:underline" href={sermonPath(sermon)}>
            {title}
          </Link>
        </Heading>
        {speaker && (
          <p className="mt-0.5 text-base md:text-lg">
            <Link className="hover:underline" href={speakerPath(speaker)}>
              {curlyQuotes(speaker.name)}
            </Link>
          </p>
        )}
        <p className={cn('mt-1 text-sm', !featured && 'text-navy/75')}>{when}</p>
        {about.length > 0 && !featured && <p className="mt-0.5 text-sm text-navy/75">{about}</p>}
        {audioPath && !featured && (
          <a
            className="-mb-2.5 mt-0 inline-flex min-h-11 items-center gap-1.5 font-heading text-sm font-semibold hover:underline lg:-mb-0 lg:mt-2 lg:min-h-0"
            download
            href={`${audioPath}?download`}
          >
            <ArrowDown aria-hidden="true" className="size-3.5" />
            Download Audio<span className="sr-only">: {title}</span>
          </a>
        )}
      </div>
    </div>
  )
}
