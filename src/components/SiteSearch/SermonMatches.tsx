import Link from 'next/link'
import React from 'react'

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
  <section aria-labelledby={id} className="mb-16">
    <h2 className="mb-4 text-2xl font-semibold" id={id}>
      {title}
    </h2>
    {children}
  </section>
)

// Styled like the sermon list, whose sections these sit beside
const LinkList: React.FC<{ links: { href: string; id: number | string; text: string }[] }> = ({
  links,
}) => (
  <ul className="divide-y divide-border border-y border-border">
    {links.map(({ href, id, text }) => (
      <li className="py-4" key={id}>
        <Link className="text-lg font-semibold leading-snug hover:underline" href={href}>
          {text}
        </Link>
      </li>
    ))}
  </ul>
)

/** The site search's sermons, speakers and series, each in a section of its own when any match */
export const SermonMatches: React.FC<{
  query: SermonQuery
  sermons: SermonResults
  speakers: SermonFacets['speakers']
  series: SermonFacets['series']
}> = ({ query, sermons, speakers, series }) => (
  <>
    {sermons.docs.length > 0 && (
      <Section id="search-sermons" title="Sermons">
        <SermonList headingLevel="h3" sermons={sermons.docs} />
        {sermons.totalDocs > sermons.docs.length && (
          <p className="mt-6">
            <Link className="underline" href={sermonListPath({ q: query.q })}>
              See all {sermons.totalDocs} sermons
            </Link>
          </p>
        )}
      </Section>
    )}

    {speakers.length > 0 && (
      <Section id="search-speakers" title="Speakers">
        <LinkList
          links={speakers.map((speaker) => ({
            href: speakerPath(speaker),
            id: speaker.id,
            text: speaker.name,
          }))}
        />
      </Section>
    )}

    {series.length > 0 && (
      <Section id="search-series" title="Series">
        <LinkList
          links={series.map((item) => ({ href: seriesPath(item), id: item.id, text: item.title }))}
        />
      </Section>
    )}
  </>
)
