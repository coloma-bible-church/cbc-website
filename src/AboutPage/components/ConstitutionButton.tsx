import React from 'react'

import { NewTabLink } from '@/components/NewTabLink'
import { Button } from '@/components/ui/button'

import type { AboutContent } from '../types'

/**
 * "Read Our Constitution": opens the PDF, or the document at the address, in a new tab. With
 * neither, nothing is drawn.
 */
export const ConstitutionButton: React.FC<{
  constitution: AboutContent['constitution']
  className?: string
}> = ({ constitution, className }) => {
  if (!constitution) return null
  return (
    <Button asChild className={className}>
      <NewTabLink href={constitution.href} what={constitution.isFile ? 'PDF' : undefined}>
        {constitution.label}
      </NewTabLink>
    </Button>
  )
}
