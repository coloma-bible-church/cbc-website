import type { Metadata } from 'next'

import React from 'react'

import { sermonMetadata } from '@/components/Sermons/format'
import { SermonIndex } from '@/components/Sermons/SermonIndex'
import { getSermonFacets } from '@/sermons/queries'
import { SPEAKERS_LIST_PATH, speakerPath } from '@/sermons/urls'

const TITLE = 'Sermons by speaker'

export default async function SpeakersListPage() {
  // In order of name
  const { speakers } = await getSermonFacets()
  const entries = speakers.map((speaker) => ({ ...speaker, href: speakerPath(speaker) }))

  return <SermonIndex empty="No speakers yet." entries={entries} title={TITLE} />
}

export const metadata: Metadata = sermonMetadata({
  title: TITLE,
  description: 'The speakers whose sermons you can listen to from Coloma Bible Church.',
  path: SPEAKERS_LIST_PATH,
})
