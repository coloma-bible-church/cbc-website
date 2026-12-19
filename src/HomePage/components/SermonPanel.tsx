import Link from '@/components/Link'
import React from 'react'

import { Section } from '@/components/Section'
import { SermonCard } from '@/components/Sermons/SermonCard'
import { Button } from '@/components/ui/button'
import { EMPTY } from '@/utilities/emptyStates'

import type { HomeContent } from '../types'
import { PANEL_CLASS, PANEL_HEADING_CLASS } from './panel'

/**
 * The newest sermon with a recording, the same one as the Sermons page's Latest Sermon and drawn by
 * the same card (its home look): a play button, its title, speaker and day, and once started, the
 * time left. Then a button to all of them.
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
        <div className="mt-6">
          <SermonCard headingLevel="h3" look="home" sermon={sermon} />
        </div>
      ) : (
        <p className="mt-6 text-balance">{EMPTY.sermons}</p>
      )}
      <Button asChild className="mt-7">
        <Link href="/sermons">View All Sermons</Link>
      </Button>
    </Section>
  )
}
