import Link from '@/components/Link'
import React from 'react'

import { Hero } from '@/components/Hero'
import { Section } from '@/components/Section'
import { SiteSearchForm } from '@/components/SiteSearch/SiteSearchForm'
import { Button } from '@/components/ui/button'

/**
 * What a visitor sees at an address the site doesn't have, whether mistyped or an old site's
 * address from a bookmark or a search result: the site's own heading, the way home, and the
 * search. Inside the site's layout, both for a page that isn't there ((frontend)/not-found.tsx)
 * and for an address no route matches (src/app/global-not-found.tsx).
 */
export const NotFoundContent: React.FC = () => (
  <>
    <Hero compact heading="Page not found" innerClassName="mx-auto w-full max-w-[48rem]">
      <p>The page you asked for isn’t here. It may have moved, or the address may be mistyped.</p>
    </Hero>

    <Section band="off-white" className="pt-12 pb-14" spaced={false}>
      <div className="mx-auto grid max-w-[48rem] gap-12">
        <div>
          <Button asChild>
            <Link href="/">Go home</Link>
          </Button>
        </div>

        <section aria-labelledby="not-found-search">
          <h2 className="mb-4 text-h3 font-semibold" id="not-found-search">
            Looking for a sermon?
          </h2>
          <SiteSearchForm />
        </section>
      </div>
    </Section>
  </>
)
