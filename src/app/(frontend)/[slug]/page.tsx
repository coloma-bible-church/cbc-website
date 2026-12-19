import type { Metadata } from 'next'

import { draftMode } from 'next/headers'
import { notFound } from 'next/navigation'
import React, { cache } from 'react'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { findPage, getPage, getPublishedPages } from '@/collections/Pages/queries'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { decodeSlug } from '@/utilities/decodeSlug'
import { getPreviewUser } from '@/utilities/drafts'
import { pageMetadata } from '@/utilities/pageMetadata'
import { payloadClient } from '@/utilities/payloadClient'

// Only a full build (pnpm build) uses this and generateStaticParams, to make the published pages
// ahead of time and again hourly. The deploy's build (build:ci) is compile-only and prerenders
// nothing, so each visit makes the page; what's cached is the page's data
// (src/collections/Pages/queries.ts), refreshed when it's published or a photo in Media changes.
export const revalidate = 3600

export async function generateStaticParams() {
  return (await getPublishedPages()).map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug: string
  }>
}

// Published pages come from the cache; a signed-in user previewing reads their latest draft. For
// the page and its metadata, so a draft's preview has its title in the browser's tab too. From the
// slug as the address gives it: an address that can't be decoded is no page's.
const pageBySlug = cache(async (raw: string) => {
  const slug = decodeSlug(raw)
  if (slug === null) return null
  const payload = await payloadClient()
  const previewUser = await getPreviewUser(payload)
  return previewUser ? findPage(payload, slug, previewUser) : getPage(slug)
})

/**
 * A page from Pages, at its own address: its sections, top to bottom, as published or, for a
 * signed-in user previewing, their latest draft. The first is its heading, as the header's
 * see-through bar needs.
 */
export default async function Page({ params }: Args) {
  const { isEnabled: draft } = await draftMode()
  const page = await pageBySlug((await params).slug)
  if (!page) notFound()

  return (
    <article>
      {/* A draft may not start with its heading yet; the page still has its title */}
      {page.layout?.[0]?.blockType !== 'pageHeading' && <h1 className="sr-only">{page.title}</h1>}
      <RenderBlocks blocks={page.layout} title={page.title} />
      {draft && <LivePreviewListener />}
    </article>
  )
}

export async function generateMetadata({ params }: Args): Promise<Metadata> {
  const page = await pageBySlug((await params).slug)
  if (!page) return {}

  const heading = page.layout?.find((block) => block.blockType === 'pageHeading')
  return pageMetadata({
    title: page.title,
    // Without one of its own, the introduction under its heading
    description: page.meta?.description?.trim() || heading?.intro?.trim(),
    path: `/${page.slug}`,
    image: page.meta?.image,
  })
}
