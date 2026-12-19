import Link from '@/components/Link'
import React from 'react'

import { BULLETINS_PATH } from '@/bulletins/paths'
import { BulletinPage } from '@/components/BulletinPage'
import { BulletinLabel } from '@/components/Bulletins/BulletinLabel'
import { NewTabLink } from '@/components/NewTabLink'
import { Section } from '@/components/Section'
import { EMPTY } from '@/utilities/emptyStates'

import type { HomeContent } from '../types'
import { PANEL_CLASS, PANEL_HEADING_CLASS } from './panel'

/**
 * The newest bulletin: its Sunday and a picture of its first page (the PDF icon until the site has
 * made one), both one link to the PDF, and a link to the earlier ones
 */
export const BulletinPanel: React.FC<{ content: HomeContent['panels']['bulletin'] }> = ({
  content,
}) => {
  const { bulletin, heading } = content
  return (
    <Section aria-labelledby="panel-bulletin" band="navy" className={PANEL_CLASS} spaced={false}>
      <h2 className={PANEL_HEADING_CLASS} id="panel-bulletin">
        {heading}
      </h2>
      {bulletin ? (
        <>
          <NewTabLink
            className="group mt-3 inline-flex flex-col items-center gap-3"
            href={bulletin.href}
            what="PDF"
          >
            <span className="text-[0.9375rem] group-hover:underline">
              <BulletinLabel bulletin={bulletin} />
            </span>
            <BulletinPage
              className="w-32 lg:w-36"
              preview={bulletin.preview}
              // As className: 8rem, 9rem from lg up
              sizes="(min-width: 64rem) 9rem, 8rem"
            />
          </NewTabLink>
          <p className="text-sm">
            <Link
              className="inline-block py-3 underline underline-offset-4 lg:py-1"
              href={BULLETINS_PATH}
            >
              Earlier bulletins
            </Link>
          </p>
        </>
      ) : (
        <p className="mt-3 text-balance">{EMPTY.bulletins}</p>
      )}
    </Section>
  )
}
