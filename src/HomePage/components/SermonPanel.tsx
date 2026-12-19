import Link from '@/components/Link'
import React from 'react'

import { Section } from '@/components/Section'
import { SermonPlayButton } from '@/components/Sermons/SermonPlayButton'
import { SermonTimeLeft } from '@/components/Sermons/SermonTimeLeft'
import { Button } from '@/components/ui/button'

import type { HomeContent } from '../types'
import { PANEL_CLASS, PANEL_HEADING_CLASS } from './panel'

/**
 * The newest sermon: a play button, its title, speaker and day (and once started, the time left, as
 * on the sermon cards), and a button to all of them
 */
export const SermonPanel: React.FC<{ content: HomeContent['panels']['sermon'] }> = ({
  content,
}) => {
  const { heading, sermon } = content
  return (
    <Section
      aria-labelledby="panel-sermon"
      band="light-gray"
      className={PANEL_CLASS}
      spaced={false}
    >
      <h2 className={PANEL_HEADING_CLASS} id="panel-sermon">
        {heading}
      </h2>
      {sermon ? (
        <div className="mt-6 flex items-center justify-center gap-[1.375rem]" data-sermon-card>
          {sermon.audioSrc && (
            <SermonPlayButton
              className="md:size-[3.25rem]"
              drawing="home"
              duration={sermon.duration}
              href={sermon.href}
              speaker={sermon.speaker}
              src={sermon.audioSrc}
              title={sermon.title}
            />
          )}
          <div className="min-w-0 max-w-[22rem] text-left">
            <h3 className="font-heading text-xl leading-[1.5] font-semibold text-navy">
              <Link className="hover:underline" href={sermon.href}>
                {sermon.title}
              </Link>
            </h3>
            {sermon.speaker && <p className="text-[0.9375rem]">{sermon.speaker}</p>}
            <p className="text-sm">
              <time dateTime={sermon.date}>{sermon.day}</time>
              {/* Once started, the time left, as on the sermon cards; the design shows no length */}
              {sermon.audioSrc && (
                <SermonTimeLeft
                  dot
                  href={sermon.href}
                  speaker={sermon.speaker}
                  src={sermon.audioSrc}
                  title={sermon.title}
                />
              )}
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-6 text-balance">Sermons will be listed here once they’re published.</p>
      )}
      <Button asChild className="mt-7">
        <Link href="/sermons">View All Sermons</Link>
      </Button>
    </Section>
  )
}
