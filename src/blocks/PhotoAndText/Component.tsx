import React from 'react'

import { Split } from '@/components/Split'
import { ButtonLink } from '@/HomePage/components/ButtonLink'
import type { PhotoAndTextBlock as PhotoAndTextFields } from '@/payload-types'
import { mediaPhoto, paragraphsOf } from '@/utilities/mediaPhoto'

import { toLink } from '../links'

/** A photo beside a heading, paragraphs and a button, as What to expect is on the home page */
export const PhotoAndTextBlock: React.FC<{ block: PhotoAndTextFields; id: string }> = ({
  block,
  id,
}) => {
  const photo = mediaPhoto(block.photo)
  const button = toLink(block.buttons?.[0])
  return (
    <Split
      alt={photo?.alt}
      aria-labelledby={`${id}-heading`}
      imageSide={block.photoSide}
      media={photo?.media}
      position={photo?.position}
    >
      <h2 className="text-h1 font-heading font-semibold text-band-heading" id={`${id}-heading`}>
        {block.heading}
      </h2>
      <div className="mt-2 space-y-4 text-body">
        {paragraphsOf(block.text).map((paragraph, index) => (
          <p key={index}>{paragraph}</p>
        ))}
      </div>
      {button && <ButtonLink className="mt-7" link={button} />}
    </Split>
  )
}
