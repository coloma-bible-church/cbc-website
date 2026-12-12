import React from 'react'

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
      <a href={constitution.href} rel="noopener" target="_blank">
        {constitution.label}
        <span className="sr-only">
          {constitution.isFile ? ' (PDF, opens in a new tab)' : ' (opens in a new tab)'}
        </span>
      </a>
    </Button>
  )
}
