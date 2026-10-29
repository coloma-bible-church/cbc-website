import Link from 'next/link'
import React from 'react'

import { formatSermonDate } from './format'
import { HeaderTheme } from './HeaderTheme'
import { dotted } from './SermonList'

export type SermonIndexEntry = {
  href: string
  name: string
  /** How many published sermons it has */
  count: number
  /** When the latest of them was preached */
  latest?: string
}

/** A page listing the series, speakers or services that have sermons */
export const SermonIndex: React.FC<{
  /** What the page says when there's nothing to list */
  empty: string
  entries: SermonIndexEntry[]
  title: string
}> = ({ empty, entries, title }) => (
  <div className="pt-24 pb-24">
    <HeaderTheme />
    <div className="container">
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
        <Link className="hover:underline" href="/sermons">
          Sermons
        </Link>
      </nav>

      <h1 className="mb-8 text-3xl font-semibold md:text-5xl">{title}</h1>

      {entries.length > 0 ? (
        <ul className="divide-y divide-border border-y border-border">
          {entries.map(({ count, href, latest, name }) => (
            <li className="py-4" key={href}>
              <h2 className="text-lg font-semibold leading-snug">
                <Link className="hover:underline" href={href}>
                  {name}
                </Link>
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                {dotted([
                  `${count} ${count === 1 ? 'sermon' : 'sermons'}`,
                  latest && (
                    <>
                      most recent <time dateTime={latest}>{formatSermonDate(latest)}</time>
                    </>
                  ),
                ])}
              </p>
            </li>
          ))}
        </ul>
      ) : (
        <p>{empty}</p>
      )}
    </div>
  </div>
)
