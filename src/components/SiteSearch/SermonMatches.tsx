import Link from '@/components/Link'
import React from 'react'

import { SermonIndexList } from '@/components/Sermons/SermonIndex'
import { SermonList } from '@/components/Sermons/SermonList'
import {
  sermonListPath,
  type SermonFacets,
  type SermonQuery,
  type SermonResults,
} from '@/sermons/queries'
import { seriesPath, speakerPath } from '@/sermons/urls'

const Section: React.FC<{ children: React.ReactNode; id: string; title: string }> = ({
  children,
  id,
  title,
}) => (
  <section aria-labelledby={id}>
    <h2 className="mb-6 text-h3 font-heading font-semibold" id={id}>
      {title}
    </h2>
    {children}
  </section>
)

/**
 * The site search's sermons, speakers and series, each in a section of its own when any match.
 * Speakers and series are listed as on their own index pages, with how many sermons each has.
 */
export const SermonMatches: React.FC<{
  query: SermonQuery
  sermons: SermonResults
  speakers: SermonFacets['speakers']
  series: SermonFacets['series']
}> = ({ query, sermons, speakers, series }) => (
  <div className="space-y-12">
    {sermons.docs.length > 0 && (
      <Section id="search-sermons" title="Sermons">
        <SermonList headingLevel="h3" sermons={sermons.docs} />
        {sermons.totalDocs > sermons.docs.length && (
          <p className="mt-8">
            <Link className="underline" href={sermonListPath({ q: query.q })}>
              See all {sermons.totalDocs} sermons
            </Link>
          </p>
        )}
      </Section>
    )}

    {speakers.length > 0 && (
      <Section id="search-speakers" title="Speakers">
        <SermonIndexList
          entries={speakers.map((speaker) => ({ ...speaker, href: speakerPath(speaker) }))}
          headingLevel="h3"
        />
      </Section>
    )}

    {series.length > 0 && (
      <Section id="search-series" title="Series">
        <SermonIndexList
          entries={series.map((item) => ({ ...item, href: seriesPath(item), name: item.title }))}
          headingLevel="h3"
        />
      </Section>
    )}
  </div>
)
