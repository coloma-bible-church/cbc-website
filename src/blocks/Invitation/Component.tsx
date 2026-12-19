import React from 'react'

import { ButtonLink } from '@/components/ButtonLink'
import { toLink } from '@/components/ButtonLink/toLink'
import { CtaBand } from '@/components/CtaBand'
import type { InvitationBlock as InvitationFields } from '@/payload-types'
import { curlyQuotes } from '@/utilities/typography'

/** The navy band with a heading and one button, as at the bottom of the About page */
export const InvitationBlock: React.FC<{ block: InvitationFields; id: string }> = ({
  block,
  id,
}) => {
  const button = toLink(block.button)
  return (
    <CtaBand heading={curlyQuotes(block.heading)} id={`${id}-heading`}>
      {button && <ButtonLink link={button} />}
    </CtaBand>
  )
}
