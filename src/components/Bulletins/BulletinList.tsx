import { FileText } from 'lucide-react'
import React from 'react'

import { formatFileSize } from '@/components/Sermons/format'
import { Button } from '@/components/ui/button'
import type { BulletinSummary } from '@/bulletins/queries'
import { cn } from '@/utilities/ui'

/** The newest bulletin, large, with a clear way to open it */
export const FeaturedBulletin: React.FC<{ bulletin: BulletinSummary; className?: string }> = ({
  bulletin,
  className,
}) => {
  const size = formatFileSize(bulletin.filesize)
  return (
    <section
      aria-labelledby="featured-bulletin"
      className={cn('border-l-4 border-accent bg-muted p-6 md:p-8', className)}
    >
      <h2 className="text-2xl font-semibold" id="featured-bulletin">
        This week’s bulletin
      </h2>
      <p className="mt-2 text-lg">
        <time dateTime={bulletin.sunday}>{bulletin.title}</time>
      </p>
      <Button asChild className="mt-5" size="lg">
        <a href={bulletin.url} rel="noopener">
          <FileText aria-hidden="true" />
          Open the PDF
          <span className="sr-only"> for {bulletin.title}</span>
          {size && <span className="font-normal"> ({size})</span>}
        </a>
      </Button>
    </section>
  )
}

/** Earlier bulletins, each linking its saved PDF */
export const BulletinList: React.FC<{ bulletins: BulletinSummary[]; className?: string }> = ({
  bulletins,
  className,
}) => (
  <ul className={cn('divide-y divide-border border-y border-border', className)}>
    {bulletins.map((bulletin) => {
      const size = formatFileSize(bulletin.filesize)
      return (
        <li className="py-4" key={bulletin.id}>
          <a className="text-lg font-semibold leading-snug hover:underline" href={bulletin.url}>
            <time dateTime={bulletin.sunday}>{bulletin.title}</time>
            <span className="sr-only"> (PDF)</span>
          </a>
          {size && (
            <p className="mt-1 text-sm text-muted-foreground">
              <span aria-hidden="true">PDF · </span>
              {size}
            </p>
          )}
        </li>
      )
    })}
  </ul>
)
