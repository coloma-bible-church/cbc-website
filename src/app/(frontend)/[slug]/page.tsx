import type { Metadata } from 'next'

import { draftMode } from 'next/headers'
import { notFound } from 'next/navigation'
import React from 'react'

import { RenderBlocks } from '@/blocks/RenderBlocks'
import { findPage, getPage, getPublishedPages } from '@/collections/Pages/queries'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { getPreviewUser } from '@/utilities/drafts'
import { getServerSideURL } from '@/utilities/getURL'
import { DEFAULT_OG_IMAGE, mergeOpenGraph } from '@/utilities/mergeOpenGraph'
import { payloadClient } from '@/utilities/payloadClient'
import { pageTitle } from '@/utilities/siteName'

// A page is cached and refreshed when it's published or a photo in Media changes
// (src/collections/Pages/queries.ts); this is only the safety net
export const revalidate = 3600

export async function generateStaticParams() {
  return (await getPublishedPages()).map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug: string
  }>
}

// Decoded, for addresses with characters a URL escapes
const slugOf = async (params: Args['params']) => decodeURIComponent((await params).slug)

/**
 * A page from Pages, at its own address: its sections, top to bottom, as published or, for a
 * signed-in user previewing, their latest draft. The first is its heading, as the header's
 * see-through bar needs.
 */
export default async function Page({ params }: Args) {
  const { isEnabled: draft } = await draftMode()
  const slug = await slugOf(params)
  const payload = await payloadClient()
  const previewUser = await getPreviewUser(payload)
  const page = previewUser ? await findPage(payload, slug, previewUser) : await getPage(slug)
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
  const page = await getPage(await slugOf(params))
  if (!page) return {}

  const heading = page.layout?.find((block) => block.blockType === 'pageHeading')
  const description = page.meta?.description?.trim() || heading?.intro?.trim() || undefined
  const picture = typeof page.meta?.image === 'object' ? page.meta.image : undefined
  const imagePath = picture?.sizes?.og?.url || picture?.url || DEFAULT_OG_IMAGE
  const imageUrl = /^https?:\/\//.test(imagePath) ? imagePath : `${getServerSideURL()}${imagePath}`
  const path = `/${page.slug}`

  return {
    title: pageTitle(page.title),
    description,
    alternates: { canonical: path },
    openGraph: mergeOpenGraph({
      title: pageTitle(page.title),
      description,
      url: path,
      images: [{ url: imageUrl }],
    }),
  }
}
