import type { Metadata } from 'next'

import Link from '@/components/Link'
import { permanentRedirect } from 'next/navigation'
import React from 'react'

import { getEarlierBulletins } from '@/bulletins/queries'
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

  // The newest Sunday on its own on page 1, then the earlier ones in full rows of the grid
  const results = await getEarlierBulletins(page)
  const featured = page === 1 ? (results.latest ?? undefined) : undefined
  const rest = results.docs

  return (
    <>
      <Hero compact heading="Bulletins" innerClassName="mx-auto w-full max-w-[48rem]">
        <p>The Sunday bulletin from Coloma Bible Church, saved as a PDF each week.</p>
      </Hero>

      <Section band="off-white" className="pt-12 pb-14" spaced={false}>
        <div className="mx-auto max-w-[48rem]">
          {!results.latest && (
            <p className="text-pretty" role="status">
              There are no bulletins here yet. Please check back after Sunday morning.
            </p>
          )}

          {featured && <FeaturedBulletin bulletin={featured} className="mb-10" />}

          {rest.length > 0 && (
            <section aria-labelledby="earlier-bulletins">
              <h2 className="mb-6 text-h3 font-semibold" id="earlier-bulletins">
                {featured ? 'Earlier bulletins' : 'Bulletins'}
              </h2>
              <BulletinList bulletins={rest} />
            </section>
          )}

          {page > 1 && results.docs.length === 0 && results.latest && (
            <p>
              There are no more bulletins after page {Math.max(1, results.totalPages)}.{' '}
              <Link className="underline" href={BULLETINS_PATH}>
                Back to the first page
              </Link>
            </p>
          )}

          <BulletinPagination page={results.page} totalPages={Math.max(1, results.totalPages)} />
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
