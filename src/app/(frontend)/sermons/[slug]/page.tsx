import type { Metadata } from 'next'

import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import Link from 'next/link'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { Hero } from '@/components/Hero'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { PayloadRedirects } from '@/components/PayloadRedirects'
import RichText from '@/components/RichText'
import { Section } from '@/components/Section'
import {
  formatSermonDate,
  formatSermonDay,
  serviceLabel,
  sermonMetadata,
  summarize,
} from '@/components/Sermons/format'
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
    <article>
      {/* Allows redirects for valid pages too */}
      <PayloadRedirects disableNotFound url={url} />

      {draft && <LivePreviewListener />}

      <Hero
        className="min-h-0"
        eyebrow={
          <nav aria-label="Breadcrumb">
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
        }
        heading={sermon.title}
      >
        <p className="text-body">
          {speaker && <>{speaker.name} · </>}
          <time dateTime={sermon.date}>{formatSermonDay(sermon.date)}</time>
        </p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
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

          <div className="scroll-mt-header" id="listen">
            <SermonPlayer audio={sermon.audio} className="mt-8" title={sermon.title} />
          </div>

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
      </Section>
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
