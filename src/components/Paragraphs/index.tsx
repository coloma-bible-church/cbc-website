import React from 'react'

import { paragraphsOf } from '@/utilities/mediaPhoto'
import { cn } from '@/utilities/ui'

/**
 * Words an editor typed, a paragraph for each blank-line break (a single line break is a space),
 * as everywhere the site shows such words. `className` styles them all.
 */
export const Paragraphs: React.FC<{ className?: string; text: string | null | undefined }> = ({
  className,
  text,
}) => (
  <div className={cn('space-y-4', className)}>
    {paragraphsOf(text).map((paragraph, index) => (
      <p key={index}>{paragraph}</p>
    ))}
  </div>
)
