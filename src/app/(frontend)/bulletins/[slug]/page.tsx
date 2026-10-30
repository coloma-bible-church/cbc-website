import type { Metadata } from 'next'

import configPromise from '@payload-config'
import { draftMode } from 'next/headers'
import { getPayload } from 'payload'
import React, { cache } from 'react'

import { bulletinDay } from '@/bulletins/dates'
import { getBulletin, getBulletinDraft, getBulletinSermons } from '@/bulletins/queries'
import { bulletinPath } from '@/bulletins/urls'
import { BulletinView } from '@/components/Bulletin'
import { bulletinMetadata } from '@/components/Bulletin/metadata'
import { LivePreviewListener } from '@/components/LivePreviewListener'
import { PayloadRedirects } from '@/components/PayloadRedirects'
import { getPreviewUser } from '@/utilities/drafts'

// The latest bulletins are built ahead of time; older ones are built when first visited
const PREBUILT = 20

export async function generateStaticParams() {
  const payload = await getPayload({ config: configPromise })
  const bulletins = await payload.find({
    collection: 'bulletins',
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

  return bulletins.docs.map(({ slug }) => ({ slug }))
}

type Args = {
  params: Promise<{
    slug?: string
  }>
}

export default async function BulletinPage({ params: paramsPromise }: Args) {
  const { isEnabled: draft } = await draftMode()
  // A slug is a date, with nothing to decode; anything else isn't a bulletin
  const { slug = '' } = await paramsPromise
  const url = bulletinPath({ slug })
  const bulletin = await queryBulletinBySlug(slug)

  if (!bulletin) return <PayloadRedirects url={url} />

  const sermons = await getBulletinSermons(bulletinDay(bulletin.date) ?? bulletin.slug)

  return (
    <>
      {/* Allows redirects for valid pages too */}
      <PayloadRedirects disableNotFound url={url} />

      {draft && <LivePreviewListener />}

      <BulletinView bulletin={bulletin} sermons={sermons} />
    </>
  )
}

export async function generateMetadata({ params: paramsPromise }: Args): Promise<Metadata> {
  const { slug = '' } = await paramsPromise
  const bulletin = await queryBulletinBySlug(slug)
  if (!bulletin) return {}
  return bulletinMetadata(bulletin, bulletinPath(bulletin))
}

// Published bulletins come from the cache; a signed-in user previewing reads the latest draft
const queryBulletinBySlug = cache(async (slug: string) => {
  const user = await getPreviewUser(await getPayload({ config: configPromise }))
  return user ? getBulletinDraft(slug, user) : getBulletin(slug)
})
