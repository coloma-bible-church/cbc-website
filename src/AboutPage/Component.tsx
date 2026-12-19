import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React from 'react'

import { CtaBand } from '@/components/CtaBand'
import { LabeledBand } from '@/components/LabeledBand'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { ButtonLink } from '@/HomePage/components/ButtonLink'
import { getPreviewUser } from '@/utilities/drafts'
import { paragraphsOf } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

import { AboutHero } from './components/AboutHero'
import { BeliefsBand } from './components/BeliefsBand'
import { ServiceRows } from './components/ServiceRows'
import { getAboutContent } from './data'
import { ABOUT_PHOTOS } from './images'
import type { AboutContent } from './types'

/** A band's words, a paragraph for each blank-line break, as the Band block shows them */
const Paragraphs: React.FC<{ className: string; text: string }> = ({ className, text }) => (
  <div className={cn('max-w-[42.25rem] space-y-4', className)}>
    {paragraphsOf(text).map((paragraph, index) => (
      <p key={index}>{paragraph}</p>
    ))}
  </div>
)

/** The About page's bands, from what the page shows; the hero comes first */
export const AboutSections: React.FC<{ content: AboutContent }> = ({ content }) => (
  <>
    <AboutHero constitution={content.constitution} hero={content.hero} />
    <LabeledBand band="navy" id="why" label="Why" srLabel=" we exist">
      <Paragraphs className="text-body leading-[1.35] font-medium" text={content.why} />
    </LabeledBand>
    <LabeledBand band="accent" id="who" label="Who" srLabel=" we are">
      {/* Bold, so white on orange counts as large text (3.6:1 passes at 3:1) */}
      <Paragraphs
        className="text-[1.1875rem] leading-[1.35] font-bold lg:text-xl"
        text={content.who}
      />
    </LabeledBand>
    <ServiceRows services={content.services} />
    <BeliefsBand beliefs={content.beliefs} constitution={content.constitution} />
    <CtaBand heading={content.cta.heading}>
      {/* As wide as the Read Our Constitution buttons, as designed */}
      {content.cta.button && <ButtonLink className="min-w-[13rem]" link={content.cta.button} />}
    </CtaBand>
  </>
)

/**
 * The About page: what the About page global says (an editor's latest draft, in live preview).
 * Photos an editor hasn't chosen are the built-in ones. The hero comes first, as the header's
 * see-through bar needs.
 */
export async function About() {
  const { isEnabled: draft } = await draftMode()
  const payload = await getPayload({ config: configPromise })
  const previewUser = await getPreviewUser(payload)
  const content = await getAboutContent({ previewUser, photos: ABOUT_PHOTOS })

  return (
    <>
      <AboutSections content={content} />
      {draft && <LivePreviewListener />}
    </>
  )
}
