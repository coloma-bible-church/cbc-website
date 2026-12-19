import type { Metadata } from 'next'
import { permanentRedirect } from 'next/navigation'

import React from 'react'

import { indexOrder, SermonIndex, sortEntries } from '@/components/Sermons/SermonIndex'
import { getSermonFacets, withoutEmptyParams, type SearchParams } from '@/sermons/queries'
import { SPEAKERS_LIST_PATH, speakerPath } from '@/sermons/urls'
import { EMPTY } from '@/utilities/emptyStates'
import { pageMetadata } from '@/utilities/pageMetadata'

const TITLE = 'Sermons by speaker'

type Args = { searchParams?: Promise<SearchParams> }

export default async function SpeakersListPage({ searchParams }: Args = {}) {
  const params = (await searchParams) ?? {}
  const clean = withoutEmptyParams(params, SPEAKERS_LIST_PATH)
  if (clean) permanentRedirect(clean)

  // Whoever preached most recently first, unless asked for A–Z
  const order = indexOrder(params)
  const { speakers } = await getSermonFacets()
  const entries = sortEntries(
    speakers.map((speaker) => ({ ...speaker, href: speakerPath(speaker) })),
    order,
  )

  return (
    <SermonIndex
      empty={EMPTY.speakers}
      entries={entries}
      sort={{ order, path: SPEAKERS_LIST_PATH }}
      title={TITLE}
    />
  )
}

export const metadata: Metadata = pageMetadata({
  title: TITLE,
  description: 'The speakers whose sermons you can listen to from Coloma Bible Church.',
  path: SPEAKERS_LIST_PATH,
})
