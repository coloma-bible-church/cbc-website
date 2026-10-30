import type { Metadata } from 'next'

import Link from 'next/link'
import React from 'react'

import { formatBulletinDate } from '@/bulletins/dates'
import { getBulletinList, type BulletinListItem } from '@/bulletins/queries'
import { BULLETIN_PATH, BULLETINS_PATH, bulletinPath } from '@/bulletins/urls'
import { sermonMetadata } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'

const TITLE = 'Bulletins'

// The list comes latest first, so each year's bulletins do too, and the years follow in order
function byYear(bulletins: BulletinListItem[]): [string, BulletinListItem[]][] {
  const years = new Map<string, BulletinListItem[]>()
  for (const bulletin of bulletins) {
    const year = bulletin.slug.slice(0, 4)
    years.set(year, [...(years.get(year) ?? []), bulletin])
  }
  return [...years]
}

/** Every published bulletin by date, the latest first */
export default async function BulletinsPage() {
  const bulletins = await getBulletinList()

  return (
    <div className="pt-24 pb-24">
      <HeaderTheme />
      <div className="container">
        <h1 className="mb-4 text-3xl font-semibold md:text-5xl">{TITLE}</h1>

        {bulletins.length > 0 ? (
          <>
            <p className="mb-8">
              <Link className="underline" href={BULLETIN_PATH}>
                The latest bulletin
              </Link>
            </p>
            {byYear(bulletins).map(([year, docs]) => (
              <section aria-labelledby={`year-${year}`} className="mb-10" key={year}>
                <h2 className="mb-3 text-2xl font-semibold" id={`year-${year}`}>
                  {year}
                </h2>
                <ul className="divide-y divide-border border-y border-border">
                  {docs.map((bulletin) => (
                    <li className="py-3" key={bulletin.id}>
                      <Link className="hover:underline" href={bulletinPath(bulletin)}>
                        <time dateTime={bulletin.slug}>{formatBulletinDate(bulletin.slug)}</time>
                      </Link>
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </>
        ) : (
          <p>No bulletins yet.</p>
        )}
      </div>
    </div>
  )
}

export const metadata: Metadata = sermonMetadata({
  title: TITLE,
  description: 'The weekly bulletins of Coloma Bible Church: orders of service and announcements.',
  path: BULLETINS_PATH,
})
