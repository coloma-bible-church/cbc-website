import type { Metadata } from 'next'

import React from 'react'

import { bulletinDay } from '@/bulletins/dates'
import { getBulletinSermons, getLatestBulletin } from '@/bulletins/queries'
import { BULLETIN_PATH } from '@/bulletins/urls'
import { BulletinView } from '@/components/Bulletin'
import { bulletinMetadata } from '@/components/Bulletin/metadata'
import { sermonMetadata } from '@/components/Sermons/format'
import { HeaderTheme } from '@/components/Sermons/HeaderTheme'

/** The latest published bulletin, at an address that stays the same from week to week */
export default async function LatestBulletinPage() {
  const bulletin = await getLatestBulletin()

  if (!bulletin) {
    return (
      <div className="pt-24 pb-24">
        <HeaderTheme />
        <div className="container">
          <h1 className="mb-6 text-3xl font-semibold md:text-5xl">Bulletin</h1>
          <p>No bulletin has been published yet.</p>
        </div>
      </div>
    )
  }

  const sermons = await getBulletinSermons(bulletinDay(bulletin.date) ?? bulletin.slug)
  return <BulletinView bulletin={bulletin} sermons={sermons} />
}

export async function generateMetadata(): Promise<Metadata> {
  const bulletin = await getLatestBulletin()
  return bulletin
    ? bulletinMetadata(bulletin, BULLETIN_PATH)
    : sermonMetadata({ title: 'Bulletin', path: BULLETIN_PATH, noindex: true })
}
