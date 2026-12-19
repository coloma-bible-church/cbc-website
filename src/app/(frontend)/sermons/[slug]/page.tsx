import type { Metadata } from 'next'

import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { Hero } from '@/components/Hero'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import RichText from '@/components/RichText'
import { Section } from '@/components/Section'
import {
  formatSermonDate,
  formatSermonDay,
  serviceLabel,
  summarize,
} from '@/components/Sermons/format'
import { SermonPlayer } from '@/components/Sermons/SermonPlayer'
import type { Sermon } from '@/payload-types'
import { formatPassage } from '@/sermons/bible'
import { getSermon, getSermonDraft, sermonListPath } from '@/sermons/queries'
import { seriesPath, sermonPath, servicePath, speakerPath } from '@/sermons/urls'
import { getPreviewUser } from '@/utilities/drafts'
import { pageMetadata } from '@/utilities/pageMetadata'
import { curlyQuotes } from '@/utilities/typography'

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
  const sermon = await querySermonBySlug(decodedSlug)

  if (!sermon) notFound()

  const speaker = typeof sermon.speaker === 'object' ? sermon.speaker : null
  const series = typeof sermon.series === 'object' ? sermon.series : null
  const service = serviceLabel(sermon.service)
  const passages = sermon.passages ?? []
  const title = curlyQuotes(sermon.title)

  return (
    <article>
      {draft && <LivePreviewListener />}

      <Hero
        compact
        innerClassName="mx-auto w-full max-w-[48rem]"
        eyebrow={
          <nav aria-label="Breadcrumb">
            <Link className="hover:underline" href="/sermons">
              Sermons
            </Link>
            {series && (
              <>
                <span aria-hidden="true"> / </span>
                <Link className="hover:underline" href={seriesPath(series)}>
                  {curlyQuotes(series.title)}
                </Link>
              </>
            )}
          </nav>
        }
        heading={title}
      >
        <p className="text-body">
          {speaker && (
            <>
              <Link className="hover:underline" href={speakerPath(speaker)}>
                {curlyQuotes(speaker.name)}
              </Link>{' '}
              ·{' '}
            </>
          )}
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

            {series && (
              <>
                <dt className="text-muted-foreground">Series</dt>
                <dd>
                  <Link className="underline" href={seriesPath(series)}>
                    {curlyQuotes(series.title)}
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
            <SermonPlayer
              audio={sermon.audio}
              className="mt-8"
              href={sermonPath(sermon)}
              speaker={speaker && curlyQuotes(speaker.name)}
              title={title}
            />
          </div>

          {sermon.description && <p className="mt-8 whitespace-pre-line">{sermon.description}</p>}

          {sermon.outline && hasContent(sermon.outline) && (
            <section aria-labelledby="sermon-outline" className="mt-12">
              <h2 className="mb-4 text-h3 font-semibold" id="sermon-outline">
                Outline
              </h2>
              {/* At the size of the rest of the page's text, with its bold and links in navy */}
              <RichText
                className="text-body [--tw-prose-bold:currentColor] [--tw-prose-links:currentColor]"
                data={sermon.outline}
                enableGutter={false}
              />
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
  const title = curlyQuotes(sermon.title)
  return pageMetadata({
    // Search results and browser tabs tell apart sermons with the same title by their date
    title: (await sharesTitle(sermon)) ? `${title}, ${formatSermonDate(sermon.date)}` : title,
    description: sermon.description
      ? summarize(sermon.description)
      : [speaker && curlyQuotes(speaker.name), formatSermonDate(sermon.date), sermon.passageLabel]
          .filter(Boolean)
          .join(' · '),
    path: `/sermons/${sermon.slug}`,
  })
}

/**
 * Whether another published sermon has this one's title, as many of the old site's do ("Sermon on
 * the Mount Cont."), as visitors see it: "God's Love" and "God’s Love" are both “God’s Love”.
 * Looked up as the page is built. The page reads the sermon through the cache that saving any
 * sermon expires (revalidateSermon), so each page is built again after a save.
 */
async function sharesTitle({ id, title }: Pick<Sermon, 'id' | 'title'>): Promise<boolean> {
  const payload = await getPayload({ config: configPromise })
  const { docs } = await payload.find({
    collection: 'sermons',
    depth: 0,
    // As a visitor sees them: published sermons only
    overrideAccess: false,
    pagination: false,
    select: { title: true },
    where: {
      // With quotes, each one matches any one character (as in the site search), which finds the
      // titles with the other kind too; they're compared as shown below
      title: /['"‘’“”]/.test(title) ? { like: title.replace(/['"‘’“”]/g, '_') } : { equals: title },
      id: { not_equals: id },
    },
  })
  const shown = curlyQuotes(title)
  return docs.some((doc) => curlyQuotes(doc.title) === shown)
}

// Published sermons come from the cache; a signed-in user previewing reads the latest draft
const querySermonBySlug = cache(async (slug: string) => {
  const user = await getPreviewUser(await getPayload({ config: configPromise }))
  return user ? getSermonDraft(slug, user) : getSermon(slug)
})
