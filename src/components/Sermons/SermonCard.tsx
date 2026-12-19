import Link from '@/components/Link'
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
import { DownloadAudioLink } from './DownloadAudioLink'
import { formatSermonDay, serviceLabel } from './format'
import { SermonPlayButton } from './SermonPlayButton'
import { SermonTimeLeft } from './SermonTimeLeft'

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
 * How a card looks: `list` in the sermon lists; `featured`, the Sermons page's "Latest Sermon" on
 * its navy band; `home`, the home page's "Most Recent Sermon" on its light-gray band, centered, with
 * the home page's play button. The latest sermon is the same one in both places (getLatestSermon),
 * and shows the same there: its title, speaker and day, and once started, the time left. Neither
 * frame draws its service or length, or the list's passage, series and download link.
 */
export type SermonCardLook = 'list' | 'featured' | 'home'

/**
 * One sermon: a play button beside its title, speaker, when and what it's on, and a download link
 * (see SermonCardLook for what each look shows). The play button and the time left follow how much
 * of it this visitor has heard (./player.ts).
 */
export const SermonCard: React.FC<{
  /** The heading level of the title, one below the page's own heading */
  headingLevel?: 'h2' | 'h3'
  /** Leaves out what the whole page is already about */
  hide?: 'speaker' | 'series' | 'service'
  look?: SermonCardLook
  sermon: SermonListItem
}> = ({ headingLevel: Heading = 'h3', hide, look = 'list', sermon }) => {
  const listed = look === 'list'
  const home = look === 'home'
  const preacher = typeof sermon.speaker === 'object' ? sermon.speaker : undefined
  const speaker = hide !== 'speaker' && preacher
  const series = hide !== 'series' && typeof sermon.series === 'object' && sermon.series
  const audio = typeof sermon.audio === 'object' ? sermon.audio : undefined
  const service = listed && hide !== 'service' ? sermon.service : undefined
  const audioPath = audio ? sermonAudioPath(audio) : undefined
  const title = curlyQuotes(sermon.title)
  const href = sermonPath(sermon)
  // The now-playing bar names the speaker, even on the speaker's own page, where the card doesn't
  const speakerName = preacher ? curlyQuotes(preacher.name) : undefined
  // The list shows a recording's length until it's started; the latest sermon only the time left
  const length = listed ? audio?.duration : undefined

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
    // Its length, or once started, the time left ("18:42 left", "18 min left · Resume", "Played");
    // without a length, the time left follows this line (below)
    length ? (
      audioPath ? (
        <SermonTimeLeft
          fallback={formatDuration(length)}
          href={href}
          key="duration"
          speaker={speakerName}
          src={audioPath}
          title={title}
        />
      ) : (
        <span className="whitespace-nowrap" key="duration">
          {formatDuration(length)}
        </span>
      )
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
    <div
      className={cn(
        'flex',
        // The home page's as its frame draws it: 22px between the button and the words, centered
        home ? 'items-center justify-center gap-[1.375rem]' : 'items-start gap-4 md:gap-5',
        !listed && 'text-left',
      )}
      data-sermon-card
    >
      <SermonPlayButton
        className={home ? 'md:size-[3.25rem]' : undefined}
        drawing={home ? 'home' : 'watch'}
        duration={audio?.duration}
        href={href}
        speaker={speakerName}
        src={audioPath}
        title={title}
      />
      <div className={cn('min-w-0', home && 'max-w-[22rem]')}>
        {/* In the lists, Manrope, as the Watch frame draws them; the latest sermon keeps the
            headings' Poppins */}
        <Heading
          className={cn(
            // text-pretty: a long title doesn't leave one word alone on its last line
            'text-xl font-semibold text-pretty [overflow-wrap:anywhere]',
            home ? 'leading-[1.5]' : 'leading-snug',
            listed && 'font-sans',
          )}
        >
          <Link className="hover:underline" href={href}>
            {title}
          </Link>
        </Heading>
        {/* 15px, as every frame draws the speaker's name */}
        {speaker && (
          <p className={cn('text-[0.9375rem]', !home && 'mt-0.5')}>
            <Link className="hover:underline" href={speakerPath(speaker)}>
              {curlyQuotes(speaker.name)}
            </Link>
          </p>
        )}
        <p className={cn('text-sm', !home && 'mt-1', listed && 'text-navy/75')}>
          {when}
          {/* Without a length shown, the time left once it's started: always for the latest
              sermon, whose frames show no length, and in a list for a recording whose length the
              site doesn't know */}
          {audioPath && !length && (
            <SermonTimeLeft dot href={href} speaker={speakerName} src={audioPath} title={title} />
          )}
        </p>
        {about.length > 0 && listed && <p className="mt-0.5 text-sm text-navy/75">{about}</p>}
        {audioPath && listed && (
          <DownloadAudioLink
            className="-mb-2.5 mt-0 lg:-mb-0 lg:mt-2"
            href={`${audioPath}?download`}
            title={title}
          />
        )}
      </div>
    </div>
  )
}
