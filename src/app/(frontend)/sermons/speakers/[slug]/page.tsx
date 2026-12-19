import type { Metadata } from 'next'

import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { summarize } from '@/components/Sermons/format'
import {
  SermonGroup,
  sermonGroupMetadata,
  sermonGroupQuery,
} from '@/components/Sermons/SermonGroup'
import { getSpeaker, type SearchParams } from '@/sermons/queries'
import { SPEAKERS_LIST_PATH, speakerPath } from '@/sermons/urls'
import { decodeSlug } from '@/utilities/decodeSlug'
import { curlyQuotes } from '@/utilities/typography'

const LABEL = 'Speaker'

type Args = {
  params: Promise<{ slug?: string }>
  searchParams: Promise<SearchParams>
}

// The page and its metadata share one lookup, which for an unknown slug reaches the database.
// Decoded to support slugs with special characters; an address that can't be decoded is no one's.
const querySpeaker = cache(async (raw = '') => {
  const slug = decodeSlug(raw)
  return slug === null ? null : getSpeaker(slug)
})

export default async function SpeakerPage({ params, searchParams }: Args) {
  const speaker = await querySpeaker((await params).slug)
  if (!speaker) notFound()

  const path = speakerPath(speaker)
  return (
    <SermonGroup
      breadcrumb={{ href: SPEAKERS_LIST_PATH, label: 'Speakers' }}
      description={speaker.bio}
      filter={{ speaker: speaker.slug }}
      hide="speaker"
      image={{ resource: speaker.photo, shape: 'round' }}
      label={LABEL}
      name={speaker.name}
      path={path}
      query={await sermonGroupQuery(searchParams, path)}
      subtitle={speaker.role}
    />
  )
}

export async function generateMetadata({ params, searchParams }: Args): Promise<Metadata> {
  const speaker = await querySpeaker((await params).slug)
  if (!speaker) return {}

  return sermonGroupMetadata({
    description: speaker.bio
      ? summarize(speaker.bio)
      : `Sermons by ${curlyQuotes(speaker.name)} at Coloma Bible Church.`,
    filter: { speaker: speaker.slug },
    label: LABEL,
    name: speaker.name,
    path: speakerPath(speaker),
    searchParams,
  })
}
