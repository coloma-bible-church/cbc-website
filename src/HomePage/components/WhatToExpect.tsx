import React from 'react'

import { Paragraphs } from '@/components/Paragraphs'
import { Split } from '@/components/Split'

import type { HomeContent } from '../types'
import { ButtonLink } from './ButtonLink'

/** A photo beside what a visit is like: a short list, and a button to what the church believes */
export const WhatToExpect: React.FC<{ content: HomeContent['whatToExpect'] }> = ({ content }) => (
  <Split
    alt={content.photo.alt}
    aria-labelledby="what-to-expect"
    image={content.photo.image}
    media={content.photo.media}
    position={content.photo.position}
  >
    <h2 className="text-h1 font-heading font-semibold text-band-heading" id="what-to-expect">
      {content.heading}
    </h2>
    <Paragraphs className="mt-2 text-body" text={content.intro} />
    {content.items.length > 0 && (
      <ul className="mt-5 list-inside list-disc space-y-[1.375rem] text-body-sm leading-[1.21] font-bold text-balance lg:list-outside lg:pl-5">
        {content.items.map((item, index) => (
          <li key={`${item}-${index}`}>{item}</li>
        ))}
      </ul>
    )}
    {content.button && <ButtonLink className="mt-7" link={content.button} />}
  </Split>
)
