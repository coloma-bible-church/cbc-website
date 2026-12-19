import { FileText } from 'lucide-react'
import React from 'react'

import type { BulletinSummary } from '@/bulletins/queries'
import { bulletinDate } from '@/bulletins/sunday'
import { BulletinPage } from '@/components/BulletinPage'
import { formatFileSize } from '@/components/Sermons/format'
import { Button } from '@/components/ui/button'
import { cn } from '@/utilities/ui'

// How wide each picture is, as its box's classes and the Bulletins page's column make it (rem, as
// Tailwind's are, so they follow a larger default text size): the featured one is w-48, w-52 from
// md up; the grid's columns share the page's column, 48rem wide inside the container's padding
// (1rem a side, 2rem from md), less the gaps (gap-x-6: 1.5rem) between its 2, 3 or 4 columns.
const FEATURED_SIZES = '(min-width: 48rem) 13rem, 12rem'
const GRID_SIZES = [
  '(min-width: 64rem) calc((48rem - 4.5rem) / 4)',
  '(min-width: 48rem) calc((44rem - 4.5rem) / 4)',
  '(min-width: 40rem) calc((38rem - 3rem) / 3)',
  'calc((100vw - 3.5rem) / 2)',
].join(', ')

/**
 * The newest bulletin, large: a picture of its first page (the PDF icon until there's one) beside
 * its Sunday and a clear way to open it. The picture opens it too, but only the button is in the
 * tab order and read out, so the PDF isn't announced twice.
 */
export const FeaturedBulletin: React.FC<{ bulletin: BulletinSummary; className?: string }> = ({
  bulletin,
  className,
}) => {
  const size = formatFileSize(bulletin.filesize)
  return (
    <section
      aria-labelledby="featured-bulletin"
      className={cn(
        'flex flex-col gap-6 border-l-4 border-accent bg-muted p-6 sm:flex-row sm:items-center sm:gap-8 md:p-8',
        className,
      )}
    >
      <a
        aria-hidden="true"
        className="group shrink-0 self-center"
        href={bulletin.url}
        rel="noopener"
        tabIndex={-1}
      >
        <BulletinPage
          className="w-48 md:w-52"
          iconClassName="h-[4.875rem] w-[3.9rem]"
          preload
          preview={bulletin.preview}
          sizes={FEATURED_SIZES}
        />
      </a>
      <div>
        <h2 className="text-h3 font-semibold" id="featured-bulletin">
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
            {size && <span className="font-sans font-normal"> ({size})</span>}
          </a>
        </Button>
      </div>
    </section>
  )
}

/**
 * Earlier bulletins: a grid of their first pages (the PDF icon for any without a picture yet),
 * each over its date, which together are one link to its PDF
 */
export const BulletinList: React.FC<{ bulletins: BulletinSummary[]; className?: string }> = ({
  bulletins,
  className,
}) => (
  <ul className={cn('grid grid-cols-2 gap-x-6 gap-y-8 sm:grid-cols-3 md:grid-cols-4', className)}>
    {bulletins.map((bulletin) => {
      const size = formatFileSize(bulletin.filesize)
      return (
        <li className="text-center" key={bulletin.id}>
          <a className="group flex flex-col items-center gap-3" href={bulletin.url}>
            <BulletinPage
              className="w-full"
              iconClassName="h-[4.0625rem] w-[3.25rem]"
              preview={bulletin.preview}
              sizes={GRID_SIZES}
            />
            <span className="text-base font-semibold text-balance leading-snug group-hover:underline">
              <time dateTime={bulletin.sunday}>{bulletinDate(bulletin.sunday)}</time>
              <span className="sr-only"> bulletin (PDF)</span>
            </span>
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
