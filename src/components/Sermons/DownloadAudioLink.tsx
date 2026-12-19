import React from 'react'

import { DownloadArrowIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'

/**
 * "Download Audio" for a sermon's recording, the same in the sermon lists and on a sermon's own
 * page: the arrow, the words in the headings' font, and for screen readers which sermon it is. Below
 * lg it's 44px tall, an easy target for a finger; `className` places it (margins). `details` say what
 * the file is ("MP3, 45 min, 30 MB"), after the link in muted text.
 */
export const DownloadAudioLink: React.FC<{
  className?: string
  details?: string
  /** The site's address for the recording, with ?download (sermonAudioPath) */
  href: string
  /** The sermon's title, as the page shows it */
  title: string
}> = ({ className, details, href, title }) => (
  <>
    <a
      className={cn(
        'inline-flex min-h-11 items-center gap-1.5 font-heading text-sm font-semibold hover:underline lg:min-h-0',
        className,
      )}
      download
      href={href}
    >
      <DownloadArrowIcon />
      Download Audio<span className="sr-only">: {title}</span>
    </a>
    {details && <span className="text-sm text-muted-foreground"> ({details})</span>}
  </>
)
