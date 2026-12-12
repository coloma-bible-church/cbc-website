import Link from 'next/link'
import React from 'react'

import { Section } from '@/components/Section'
import { SermonPlayButton } from '@/components/Sermons/SermonPlayButton'
import { Button } from '@/components/ui/button'

import type { HomeContent } from '../types'
import { PANEL_CLASS } from './panel'

/** The newest sermon: a play button, its title, speaker and day, and a button to all of them */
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
      <h2 className="text-h3 font-heading font-semibold text-band-heading" id="panel-sermon">
        {heading}
      </h2>
      {sermon ? (
        <div className="mt-6 flex items-center justify-center gap-[1.375rem]">
          {sermon.audioSrc && (
            <SermonPlayButton
              className="md:size-[3.25rem]"
              href={sermon.href}
              src={sermon.audioSrc}
              title={sermon.title}
            />
          )}
          <div className="max-w-[18.75rem] text-left">
            <h3 className="font-heading text-xl leading-[1.5] font-semibold text-navy">
              <Link className="hover:underline" href={sermon.href}>
                {sermon.title}
              </Link>
            </h3>
            {sermon.speaker && <p className="text-[0.9375rem]">{sermon.speaker}</p>}
            <p className="text-sm">
              <time dateTime={sermon.date}>{sermon.day}</time>
            </p>
          </div>
        </div>
      ) : (
        <p className="mt-6">Sermons will be listed here once they’re published.</p>
      )}
      <Button asChild className="mt-7">
        <Link href="/sermons">View All Sermons</Link>
      </Button>
    </Section>
  )
}
