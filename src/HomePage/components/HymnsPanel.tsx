import { ArrowUpRight } from 'lucide-react'
import React from 'react'

import { Section } from '@/components/Section'

import type { HomeContent } from '../types'
import { PANEL_CLASS, PANEL_HEADING_CLASS } from './panel'

/**
 * The newest hymns, each a link to a recording on YouTube if it has one. 24px, because white on
 * the orange is 3.6:1, which is enough only for large text.
 */
export const HymnsPanel: React.FC<{ content: HomeContent['panels']['hymns'] }> = ({ content }) => (
  <Section aria-labelledby="panel-hymns" band="accent" className={PANEL_CLASS} spaced={false}>
    <h2 className={PANEL_HEADING_CLASS} id="panel-hymns">
      {content.heading}
    </h2>
    {content.hymns.length > 0 ? (
      <ul className="mt-6 space-y-1 text-[1.5rem] leading-[1.35] font-medium">
        {content.hymns.map((hymn, index) => (
          <li key={`${hymn.title}-${index}`}>
            {hymn.youtubeUrl?.startsWith('https://') ? (
              <a
                className="underline underline-offset-4"
                href={hymn.youtubeUrl}
                rel="noopener"
                target="_blank"
              >
                {hymn.title}
                <ArrowUpRight
                  aria-hidden="true"
                  className="ml-2 inline size-4"
                  strokeWidth={1.5}
                />{' '}
                <span className="sr-only">(YouTube, opens in a new tab)</span>
              </a>
            ) : (
              hymn.title
            )}
          </li>
        ))}
      </ul>
    ) : (
      <p className="mt-6 text-[1.5rem] leading-[1.35]">New hymns will be listed here.</p>
    )}
  </Section>
)
