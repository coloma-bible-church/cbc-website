import React from 'react'

import { type Breadcrumb, Breadcrumbs } from '@/components/Breadcrumbs'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { cn } from '@/utilities/ui'

/**
 * The column an inner page's heading and body share: narrow for reading (a sermon, the bulletins,
 * the events), wide for lists that go two across (the series, speakers and services, and search).
 * One width for both, so the heading always lines up with what's under it.
 */
const COLUMNS = {
  narrow: 'max-w-[48rem]',
  wide: 'max-w-[58rem]',
} as const

export type InnerPageWidth = keyof typeof COLUMNS

type InnerPageProps = {
  /** The page's heading, its h1 */
  title: React.ReactNode
  /** The way back up, above the title: Sermons / Series */
  breadcrumbs?: Breadcrumb[]
  /** What the page is, in capitals under the breadcrumbs: "Sermon series" */
  label?: string
  /** Under the title: a sentence about the page, or a sermon's speaker and date */
  intro?: React.ReactNode
  /** Beside the title on a wide screen, under it on a narrow one: a series' image */
  aside?: React.ReactNode
  /** The column both the heading and the body line up to */
  width: InnerPageWidth
  /** The page's body, on the off-white band under the heading */
  children?: React.ReactNode
}

/**
 * An inner page: a compact navy heading over the off-white body, both in one column. Bulletins,
 * Events, Search, a sermon, the lists of series, speakers and services, and "Page not found" are
 * all laid out by it, so they can't drift apart. The fixed pages (Home, About, Sermons, Resources,
 * Contact) have photo heroes of their own.
 */
export const InnerPage: React.FC<InnerPageProps> = ({
  aside,
  breadcrumbs,
  children,
  intro,
  label,
  title,
  width,
}) => {
  const column = COLUMNS[width]
  const trail = breadcrumbs?.length ? breadcrumbs : undefined
  const eyebrow =
    trail || label ? (
      <>
        {trail && <Breadcrumbs className={label ? 'mb-2' : undefined} items={trail} />}
        {label && <p className="uppercase">{label}</p>}
      </>
    ) : undefined

  return (
    <>
      <Hero
        aside={aside}
        compact
        eyebrow={eyebrow}
        heading={title}
        innerClassName={cn('mx-auto w-full', column)}
      >
        {intro}
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className={cn('mx-auto', column)}>{children}</div>
      </Section>
    </>
  )
}
