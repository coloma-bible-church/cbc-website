import React from 'react'

import { ButtonLink } from '@/components/ButtonLink'
import { toLink } from '@/components/ButtonLink/toLink'
import { Paragraphs } from '@/components/Paragraphs'
import { Split } from '@/components/Split'
import type { PhotoAndTextBlock as PhotoAndTextFields } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'
import { curlyQuotes } from '@/utilities/typography'

/** A photo beside a heading, paragraphs and a button, as What to expect is on the home page */
export const PhotoAndTextBlock: React.FC<{ block: PhotoAndTextFields; id: string }> = ({
  block,
  id,
}) => {
  const button = toLink(block.buttons?.[0])
  return (
    <Split
      aria-labelledby={`${id}-heading`}
      imageSide={block.photoSide}
      photo={mediaPhoto(block.photo)}
    >
      <h2 className="text-h1 font-heading font-semibold text-band-heading" id={`${id}-heading`}>
        {curlyQuotes(block.heading)}
      </h2>
      <Paragraphs className="mt-2 text-body" text={block.text} />
      {button && <ButtonLink className="mt-7" link={button} />}
    </Split>
  )
}
