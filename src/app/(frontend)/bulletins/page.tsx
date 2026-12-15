import type { Metadata } from 'next'

import Link from 'next/link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { getBulletins } from '@/bulletins/queries'
import { BULLETINS_PATH, bulletinsPath, parseBulletinPage } from '@/bulletins/paths'
import { BulletinList, FeaturedBulletin } from '@/components/Bulletins/BulletinList'
import { BulletinPagination } from '@/components/Bulletins/BulletinPagination'
import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { sermonMetadata } from '@/components/Sermons/format'

type Args = {
  searchParams: Promise<Record<string, string | string[] | undefined>>
}

export default async function BulletinsPage({ searchParams }: Args) {
  const params = await searchParams
  const page = parseBulletinPage(params.page)
  // ?page=1, ?page=007 and anything that isn't a page number go to the page's own address
  if (params.page !== undefined && params.page !== (page > 1 ? String(page) : undefined)) {
    permanentRedirect(bulletinsPath(page))
  }

  const results = await getBulletins(page)
  const featured = page === 1 ? results.docs[0] : undefined
  const rest = featured ? results.docs.slice(1) : results.docs

  return (
    <>
      <Hero compact heading="Bulletins" innerClassName="mx-auto w-full max-w-[48rem]">
        <p>The Sunday bulletin from Coloma Bible Church, saved as a PDF each week.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
          {results.totalDocs === 0 && (
            <p role="status">
              There are no bulletins here yet. Please check back after Sunday morning.
            </p>
          )}

          {featured && <FeaturedBulletin bulletin={featured} className="mb-10" />}

          {rest.length > 0 && (
            <section aria-labelledby="earlier-bulletins">
              <h2 className="mb-6 text-2xl font-semibold" id="earlier-bulletins">
                {featured ? 'Earlier bulletins' : 'Bulletins'}
              </h2>
              <BulletinList bulletins={rest} />
            </section>
          )}

          {results.docs.length === 0 && results.totalDocs > 0 && (
            <p>
              There are no more bulletins after page {results.totalPages}.{' '}
              <Link className="underline" href={BULLETINS_PATH}>
                Back to the first page
              </Link>
            </p>
          )}

          <BulletinPagination page={results.page} totalPages={results.totalPages} />
        </div>
      </Section>
    </>
  )
}

export async function generateMetadata({ searchParams }: Args): Promise<Metadata> {
  const page = parseBulletinPage((await searchParams).page)
  return sermonMetadata({
    title: page > 1 ? `Bulletins, page ${page}` : 'Bulletins',
    description: 'Read the Sunday bulletin from Coloma Bible Church, saved as a PDF each week.',
    path: bulletinsPath(page),
  })
}
