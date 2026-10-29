import type { Metadata } from 'next'

import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import Link from 'next/link'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { LivePreviewListener } from '@/components/LivePreviewListener'
import { PayloadRedirects } from '@/components/PayloadRedirects'
import RichText from '@/components/RichText'
import {
  formatSermonDate,
  serviceLabel,
  sermonMetadata,
  summarize,
} from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'
import { SermonPlayer } from '@/components/Sermons/SermonPlayer'
import type { Sermon } from '@/payload-types'
import { formatPassage } from '@/sermons/bible'
import { getSermon, getSermonDraft, sermonListPath } from '@/sermons/queries'
import { seriesPath, servicePath, speakerPath } from '@/sermons/urls'
import { getPreviewUser } from '@/utilities/drafts'

// The newest sermons are built ahead of time; older ones are built when first visited
const PREBUILT = 100

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const sermons = await payload.find({
    collection: 'sermons',
    depth: 0,
    draft: false,
    limit: PREBUILT,
    overrideAccess: false,
    pagination: false,
    select: {
      slug: true,
    },
    sort: '-date',
  })

  return sermons.docs.map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

// An empty editor still holds one empty paragraph
const hasContent = (outline: Sermon['outline']) =>
  Boolean(
    outline?.root?.children?.some(
      (node) => node.type !== 'paragraph' || (node.children as unknown[] | undefined)?.length,
    ),
  )

export default async function SermonPage({ params: paramsPromise }: Args) {
  const { isEnabled: draft } = await draftMode()
  const { slug = '' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const url = '/sermons/' + decodedSlug
  const sermon = await querySermonBySlug(decodedSlug)

  if (!sermon) return <PayloadRedirects url={url} />

  const speaker = typeof sermon.speaker === 'object' ? sermon.speaker : null
  const series = typeof sermon.series === 'object' ? sermon.series : null
  const service = serviceLabel(sermon.service)
  const passages = sermon.passages ?? []

  return (
    <article className="pt-24 pb-24">
      <HeaderTheme />

      {/* Allows redirects for valid pages too */}
      <PayloadRedirects disableNotFound url={url} />

      {draft && <LivePreviewListener />}

      <div className="container">
        <div className="mx-auto max-w-[48rem]">
          <nav aria-label="Breadcrumb" className="mb-4 text-sm text-muted-foreground">
            <Link className="hover:underline" href="/sermons">
              Sermons
            </Link>
            {series && (
              <>
                <span aria-hidden="true"> / </span>
                <Link className="hover:underline" href={seriesPath(series)}>
                  {series.title}
                </Link>
              </>
            )}
          </nav>

          <h1 className="mb-6 text-3xl font-semibold md:text-5xl">{sermon.title}</h1>

          <dl className="grid grid-cols-[auto_1fr] gap-x-6 gap-y-2">
            <dt className="text-muted-foreground">Preached</dt>
            <dd>
              <time dateTime={sermon.date}>{formatSermonDate(sermon.date)}</time>
              {sermon.service && service && (
                <>
                  ,{' '}
                  <Link className="underline" href={servicePath(sermon.service)}>
                    {service}
                  </Link>
                </>
              )}
            </dd>

            {speaker && (
              <>
                <dt className="text-muted-foreground">Speaker</dt>
                <dd>
                  <Link className="underline" href={speakerPath(speaker)}>
                    {speaker.name}
                  </Link>
                </dd>
              </>
            )}

            {series && (
              <>
                <dt className="text-muted-foreground">Series</dt>
                <dd>
                  <Link className="underline" href={seriesPath(series)}>
                    {series.title}
                  </Link>
                </dd>
              </>
            )}

            {passages.length > 0 && (
              <>
                <dt className="text-muted-foreground">
                  {passages.length === 1 ? 'Passage' : 'Passages'}
                </dt>
                <dd>
                  {passages.map((passage, index) => {
                    const label = formatPassage(passage)
                    return (
                      <React.Fragment key={passage.id ?? index}>
                        {index > 0 && '; '}
                        {/* Finds the other sermons on the same passage */}
                        <Link
                          aria-label={`Sermons on ${label}`}
                          className="underline"
                          href={sermonListPath({ q: label })}
                        >
                          {label}
                        </Link>
                      </React.Fragment>
                    )
                  })}
                </dd>
              </>
            )}
          </dl>

          <SermonPlayer audio={sermon.audio} className="mt-8" title={sermon.title} />

          {sermon.description && <p className="mt-8 whitespace-pre-line">{sermon.description}</p>}

          {sermon.outline && hasContent(sermon.outline) && (
            <section aria-labelledby="sermon-outline" className="mt-12">
              <h2 className="mb-4 text-2xl font-semibold" id="sermon-outline">
                Outline
              </h2>
              <RichText data={sermon.outline} enableGutter={false} />
            </section>
          )}
        </div>
      </div>
    </article>
  )
}

export async function generateMetadata({ params: paramsPromise }: Args): Promise<Metadata> {
  const { slug = '' } = await paramsPromise
  // Decode to support slugs with special characters
  const decodedSlug = decodeURIComponent(slug)
  const sermon = await querySermonBySlug(decodedSlug)
  if (!sermon) return {}

  const speaker = typeof sermon.speaker === 'object' ? sermon.speaker : null
  return sermonMetadata({
    title: sermon.title,
    description: sermon.description
      ? summarize(sermon.description)
      : [speaker?.name, formatSermonDate(sermon.date), sermon.passageLabel]
          .filter(Boolean)
          .join(' · '),
    path: `/sermons/${sermon.slug}`,
  })
}

// Published sermons come from the cache; a signed-in user previewing reads the latest draft
const querySermonBySlug = cache(async (slug: string) => {
  const user = await getPreviewUser(await getPayload({ config: configPromise }))
  return user ? getSermonDraft(slug, user) : getSermon(slug)
})
