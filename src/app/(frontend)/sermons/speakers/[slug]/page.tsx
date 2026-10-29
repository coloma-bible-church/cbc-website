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
import { getSpeaker, sermonListPath } from '@/sermons/queries'
import { SPEAKERS_LIST_PATH } from '@/sermons/urls'

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const speakers = await payload.find({
    collection: 'speakers',
    depth: 0,
    overrideAccess: false,
    pagination: false,
    select: {
      slug: true,
    },
  })

  return speakers.docs.map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function SpeakerPage({ params: paramsPromise }: Args) {
  const { slug = '' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const url = '/sermons/speakers/' + decodedSlug
  const found = await querySpeaker(decodedSlug)

  if (!found) return <PayloadRedirects url={url} />

  const { speaker, sermons } = found
  const photo = typeof speaker.photo === 'object' ? speaker.photo : null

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
          <Link className="hover:underline" href={SPEAKERS_LIST_PATH}>
            Speakers
          </Link>
        </nav>

        <header className="mb-12 flex flex-col gap-6 sm:flex-row sm:items-start">
          {photo && (
            <div className="relative size-32 shrink-0 overflow-hidden rounded-full">
              <Media fill imgClassName="object-cover" resource={photo} size="8rem" />
            </div>
          )}
          <div>
            {speaker.role && (
              <p className="text-sm uppercase text-muted-foreground">{speaker.role}</p>
            )}
            <h1 className="mt-1 mb-4 text-3xl font-semibold md:text-5xl">{speaker.name}</h1>
            {speaker.bio && <p className="max-w-[48rem] whitespace-pre-line">{speaker.bio}</p>}
          </div>
        </header>

        <h2 className="mb-4 text-2xl font-semibold">
          {!sermons.totalDocs
            ? 'No sermons yet'
            : sermons.totalDocs > sermons.docs.length
              ? 'Latest sermons'
              : 'Sermons'}
        </h2>
        {sermons.docs.length > 0 && (
          <SermonList headingLevel="h3" hide="speaker" sermons={sermons.docs} />
        )}
        {sermons.totalDocs > sermons.docs.length && (
          <p className="mt-6">
            <Link className="underline" href={sermonListPath({ speaker: speaker.slug })}>
              See all {sermons.totalDocs} sermons by {speaker.name}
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
  const found = await querySpeaker(decodedSlug)
  if (!found) return {}

  const { speaker } = found
  return sermonMetadata({
    title: speaker.name,
    description: speaker.bio
      ? summarize(speaker.bio)
      : `Sermons by ${speaker.name} at Coloma Bible Church`,
    path: `/sermons/speakers/${speaker.slug}`,
  })
}

// The page and its metadata share one lookup, which for an unknown slug reaches the database
const querySpeaker = cache(getSpeaker)
