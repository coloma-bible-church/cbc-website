import React from 'react'

import { Accordion } from '@/components/Accordion'
import { LabeledBand } from '@/components/LabeledBand'
import { Button } from '@/components/ui/button'

import type { AboutContent } from '../types'
import { ConstitutionButton } from './ConstitutionButton'

/**
 * WHAT: a summary of what the church believes, then its statement in sections that open, and the
 * constitution button. /about#beliefs comes here.
 */
export const BeliefsBand: React.FC<{
  beliefs: AboutContent['beliefs']
  constitution: AboutContent['constitution']
}> = ({ beliefs, constitution }) => (
  <LabeledBand
    align="start"
    band="light-gray"
    className="lg:pt-[3.125rem] lg:pb-[5.4375rem]"
    id="beliefs"
    label="What"
    srLabel=" we believe"
  >
    <p className="max-w-[42.25rem] text-body">{beliefs.summary}</p>
    {beliefs.articles.length > 0 && (
      <div className="mt-8 space-y-[0.6875rem] lg:space-y-[1.1875rem]">
        {beliefs.articles.map((article, index) => (
          <Accordion key={`${article.title}-${index}`} title={article.title}>
            {article.paragraphs.map((paragraph, i) => (
              <p key={i}>{paragraph}</p>
            ))}
          </Accordion>
        ))}
      </div>
    )}
    {beliefs.fullStatement && (
      <Button asChild className="mt-6" variant="outline">
        <a href={beliefs.fullStatement.href} rel="noopener" target="_blank">
          Read the Full Statement (PDF)
          <span className="sr-only"> (opens in a new tab)</span>
        </a>
      </Button>
    )}
    {constitution && (
      <div className="mt-8 flex justify-center lg:justify-start">
        <ConstitutionButton constitution={constitution} />
      </div>
    )}
  </LabeledBand>
)
