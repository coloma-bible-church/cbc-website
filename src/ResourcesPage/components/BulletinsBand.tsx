import Link from '@/components/Link'
import React from 'react'

import { BULLETINS_PATH } from '@/bulletins/paths'
import { BulletinPage } from '@/components/BulletinPage'
import { BulletinLabel } from '@/components/Bulletins/BulletinLabel'
import { NewTabLink } from '@/components/NewTabLink'
import { Section } from '@/components/Section'
import { Button } from '@/components/ui/button'
import { EMPTY } from '@/utilities/emptyStates'

import type { ResourcesContent } from '../types'

/**
 * The latest bulletins band: a heading, the newest few weekly PDFs (newest first, each a picture
 * of its first page, or the PDF icon until there's one, over its Sunday, one link) and a button
 * to all of them
 */
export const BulletinsBand: React.FC<{ content: ResourcesContent['bulletins'] }> = ({
  content,
}) => {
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
              <NewTabLink
                className="group flex min-h-11 flex-col items-center gap-3"
                href={bulletin.href}
                what="PDF"
              >
                <BulletinPage
                  // The same box for each, picture or icon, so the Sundays under them line up
                  className="w-36"
                  iconClassName="h-[4.0625rem] w-[3.25rem]"
                  preview={bulletin.preview}
                  sizes="9rem"
                />
                <span className="text-[0.9375rem] text-balance group-hover:underline">
                  <BulletinLabel bulletin={bulletin} />
                </span>
              </NewTabLink>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-8 text-body text-balance">{EMPTY.bulletins}</p>
      )}
      <div className="mt-10">
        <Button asChild className="max-sm:min-h-7 max-sm:px-4" variant="light">
          <Link href={BULLETINS_PATH}>View All Bulletins</Link>
        </Button>
      </div>
    </Section>
  )
}
