import React from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { SearchForm } from '@/components/Sermons/SearchForm'

/**
 * The site search box. A plain GET form that searches when sent rather than as each word is typed:
 * every search also looks through the sermons' text, which is too costly to repeat per keystroke.
 * An empty box isn't sent, and one of only spaces goes to plain /search, so there's no bare "?q=".
 */
export const SiteSearchForm: React.FC<{ q?: string }> = ({ q }) => (
  <SearchForm
    action="/search"
    aria-label="Search the site"
    className="flex gap-2"
    // Starts afresh after each search, so the box shows what was searched
    key={q}
    role="search"
  >
    <Label className="sr-only" htmlFor="search">
      Search
    </Label>
    <Input
      defaultValue={q}
      id="search"
      maxLength={100}
      name="q"
      placeholder="Words, a name or a passage, e.g. John 3:16"
      required
      type="search"
    />
    <Button size="sm" type="submit">
      Search
    </Button>
  </SearchForm>
)
