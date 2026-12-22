import React from 'react'

import { SearchIcon } from '@/components/Icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchForm } from '@/components/Sermons/SearchForm'
import { SEARCH_HINT } from '@/utilities/searchHint'

/**
 * The site search box. A plain GET form that searches when sent rather than as each word is typed:
 * every search also looks through the sermons' text, which is too costly to repeat per keystroke.
 * An empty box isn't sent, and one of only spaces goes to plain /search, so there's no bare "?q=".
 * It looks like the sermon search's box and Search button: 44px tall on a phone, with 16px words
 * until lg (Input's own) so a phone doesn't zoom in on it. On a desktop the box is 30px, to match
 * its button beside it (the sermon search's box is 28px). On a phone the button goes under the
 * box, which leaves the box the whole width; its hint (SEARCH_HINT) is short enough for 320px.
 */
export const SiteSearchForm: React.FC<{ q?: string }> = ({ q }) => (
  <SearchForm
    action="/search"
    aria-label="Search the site"
    className="flex flex-col gap-3 sm:flex-row"
    // Starts afresh after each search, so the box shows what was searched
    key={q}
    role="search"
  >
    <Label className="sr-only" htmlFor="search">
      Search
    </Label>
    <div className="relative min-w-0 sm:flex-1">
      <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
      <Input
        className="h-11 pl-9 placeholder:text-navy/75 lg:h-[1.875rem]"
        defaultValue={q}
        id="search"
        maxLength={100}
        name="q"
        placeholder={SEARCH_HINT}
        required
        type="search"
      />
    </div>
    <Button className="h-11 lg:h-[1.875rem] lg:min-h-0 lg:w-[6.5rem]" type="submit" variant="navy">
      Search
    </Button>
  </SearchForm>
)
