import Link from 'next/link'
import React from 'react'

import { BULLETINS_PATH } from '@/bulletins/paths'
import { BulletinPage } from '@/components/BulletinPage'
import { Section } from '@/components/Section'
import { Button } from '@/components/ui/button'

import type { ResourcesContent } from '../types'

/**
 * The latest bulletins band: a heading, the newest few weekly PDFs (newest first, each a picture
 * of its first page, or the PDF icon until there's one, over its Sunday, one link) and a button
 * to all of them
 */
export const BulletinsBand: React.FC<{ content: ResourcesContent['bulletins'] }> = ({
  content,
}) => {
  const anyPreview = content.bulletins.some((bulletin) => bulletin.preview)
  return (
    <Section
      aria-labelledby="resources-bulletins"
      band="accent"
      className="py-10 text-center lg:py-14"
      spaced={false}
    >
      <h2 className="text-h2 font-heading font-semibold text-band-heading" id="resources-bulletins">
        {content.heading}
      </h2>
      {content.bulletins.length > 0 ? (
        <ul className="mx-auto mt-8 flex flex-col items-center gap-8 sm:flex-row sm:flex-nowrap sm:items-start sm:justify-center sm:gap-6 lg:gap-0">
          {content.bulletins.map((bulletin, index) => (
            <li
              className="sm:w-[calc((100%-3rem)/3)] sm:max-w-64 lg:w-64"
              key={`${bulletin.href}-${index}`}
            >
              <a className="group flex min-h-11 flex-col items-center gap-3" href={bulletin.href}>
                <BulletinPage
                  // Once any has a picture, the same box for each, so the Sundays under them line up
                  className={anyPreview ? 'h-44 w-36' : undefined}
                  iconClassName="size-20"
                  preview={bulletin.preview}
                  sizes="9rem"
                />
                <span className="text-[0.9375rem] text-balance group-hover:underline">
                  {bulletin.title}
                  <span className="sr-only"> bulletin (PDF)</span>
                </span>
              </a>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-8 text-body">The newest bulletin will be here after Sunday morning.</p>
      )}
      <div className="mt-10">
        <Button asChild className="max-sm:min-h-7 max-sm:px-4" variant="light">
          <Link href={BULLETINS_PATH}>See All Bulletins</Link>
        </Button>
      </div>
    </Section>
  )
}
