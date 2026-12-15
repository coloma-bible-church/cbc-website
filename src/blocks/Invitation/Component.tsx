import React from 'react'

import { CtaBand } from '@/components/CtaBand'
import { ButtonLink } from '@/HomePage/components/ButtonLink'
import type { InvitationBlock as InvitationFields } from '@/payload-types'

import { toLink } from '../links'

/** The navy band with a heading and one button, as at the bottom of the About page */
export const InvitationBlock: React.FC<{ block: InvitationFields; id: string }> = ({
  block,
  id,
}) => {
  const button = toLink(block.button)
  return (
    <CtaBand heading={block.heading} id={`${id}-heading`}>
      {button && <ButtonLink link={button} />}
    </CtaBand>
  )
}
