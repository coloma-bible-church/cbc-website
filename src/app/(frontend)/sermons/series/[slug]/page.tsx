import type { Metadata } from 'next'

import configPromise from '@payload-config'
import Link from 'next/link'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { Media } from '@/components/Media'
import { PayloadRedirects } from '@/components/PayloadRedirects'
import { sermonMetadata, summarize } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'
import { SermonList } from '@/components/Sermons/SermonList'
import { getSeries, sermonListPath } from '@/sermons/queries'
import { SERIES_LIST_PATH } from '@/sermons/urls'

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const series = await payload.find({
    collection: 'series',
    depth: 0,
    overrideAccess: false,
    pagination: false,
    select: {
      slug: true,
    },
  })

  return series.docs.map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function SeriesPage({ params: paramsPromise }: Args) {
  const { slug = '' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const url = '/sermons/series/' + decodedSlug
  const found = await querySeries(decodedSlug)

  if (!found) return <PayloadRedirects url={url} />

  const { series, sermons } = found
  const image = typeof series.image === 'object' ? series.image : null
  const count = `${sermons.totalDocs} ${sermons.totalDocs === 1 ? 'sermon' : 'sermons'}`

  return (
    <article className="pt-24 pb-24">
      <HeaderTheme />

      {/* Allows redirects for valid pages too */}
      <PayloadRedirects disableNotFound url={url} />

      <div className="container">
        <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
          <Link className="hover:underline" href="/sermons">
            Sermons
          </Link>
          <span aria-hidden="true"> / </span>
          <Link className="hover:underline" href={SERIES_LIST_PATH}>
            Series
          </Link>
        </nav>

        <header className="mb-12 flex flex-col gap-6 md:flex-row md:items-start">
          {image && (
            <div className="relative aspect-video w-full shrink-0 overflow-hidden rounded-lg md:w-80">
              <Media
                fill
                imgClassName="object-cover"
                resource={image}
                size="(min-width: 768px) 20rem, 100vw"
              />
            </div>
          )}
          <div>
            <p className="text-sm uppercase text-muted-foreground">Sermon series</p>
            <h1 className="mt-1 mb-4 text-3xl font-semibold md:text-5xl">{series.title}</h1>
            {series.description && (
              <p className="max-w-[48rem] whitespace-pre-line">{series.description}</p>
            )}
          </div>
        </header>

        <h2 className="mb-4 text-2xl font-semibold">
          {sermons.totalDocs ? count : 'No sermons yet'}
        </h2>
        {sermons.docs.length > 0 && (
          <SermonList headingLevel="h3" hide="series" sermons={sermons.docs} />
        )}
        {sermons.totalDocs > sermons.docs.length && (
          <p className="mt-6">
            <Link className="underline" href={sermonListPath({ series: series.slug })}>
              See all {count} in this series
            </Link>
          </p>
        )}
      </div>
    </article>
  )
}

export async function generateMetadata({ params: paramsPromise }: Args): Promise<Metadata> {
  const { slug = '' } = await paramsPromise
  const decodedSlug = decodeURIComponent(slug)
  const found = await querySeries(decodedSlug)
  if (!found) return {}

  const { series } = found
  return sermonMetadata({
    title: series.title,
    description: series.description
      ? summarize(series.description)
      : `A sermon series at Coloma Bible Church`,
    path: `/sermons/series/${series.slug}`,
  })
}

// The page and its metadata share one lookup, which for an unknown slug reaches the database
const querySeries = cache(getSeries)
