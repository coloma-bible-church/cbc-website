import React from 'react'

import { ChevronDownIcon, SearchIcon } from '@/components/Icons'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BOOKS, type BookCode } from '@/sermons/bible'
import { sermonListPath, type SermonFacets, type SermonQuery } from '@/sermons/queries'
import { SERVICES } from '@/sermons/services'
import { SEARCH_HINT } from '@/utilities/searchHint'
import { curlyQuotes } from '@/utilities/typography'
import { cn } from '@/utilities/ui'
import { FilterPanel } from './FilterPanel'
import { SearchForm } from './SearchForm'

// The design's fields: a thin navy outline, square-ish, 44px tall on a phone and 28–30px on a desktop.
// Native selects, so the form works without JavaScript. Their words are 16px until lg, as the text
// boxes' are (Input's own), so the Chapter box and the Year dropdown beside it match on a tablet,
// and an iPad doesn't zoom in on the box being typed in.
const fieldClass =
  'h-11 w-full min-w-0 rounded-[3px] border border-navy bg-transparent px-3 py-1 text-base text-navy shadow-none lg:h-7 lg:text-sm'
const row2Class = 'lg:h-[1.875rem]'

/**
 * A native dropdown with the design's thin chevron in place of the browser's own arrow, so it looks
 * the same in every browser. The chevron lets clicks through to the dropdown under it.
 *
 * Its words start 13px in, as in a text box (the border and px-3), and sit at the same height:
 * a text box centers its words by the font's own height whatever the line height, so the dropdown
 * gets that height too (leading-[normal]). With the field's 20px line height its words drew a
 * pixel higher than the Chapter box's in the 30px row. It has no top or bottom padding either
 * (py-0; its height is set): the 28px row's py-1 left it less room than its line, so it stopped
 * centering its words and drew them a pixel below the search box's at some page positions.
 */
const Select: React.FC<React.SelectHTMLAttributes<HTMLSelectElement>> = ({
  className,
  ...props
}) => (
  <div className="relative">
    <select
      className={cn(
        fieldClass,
        'block appearance-none py-0 pr-8 leading-[normal] lg:h-7',
        className,
      )}
      {...props}
    />
    <ChevronDownIcon className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 lg:right-2" />
  </div>
)

const Field: React.FC<{
  children: React.ReactNode
  className?: string
  htmlFor: string
  label: string
}> = ({ children, className, htmlFor, label }) => (
  <div className={cn('flex flex-col gap-2', className)}>
    <Label className="text-base font-normal leading-none text-navy" htmlFor={htmlFor}>
      {label}
    </Label>
    {children}
  </div>
)

/**
 * The sermon search. A GET form: each search has its own address, without the empty fields. With
 * JavaScript the results update as it's filled in; the Search button still sends it.
 */
export const SermonFilters: React.FC<{ facets: SermonFacets; query: SermonQuery }> = ({
  facets,
  query,
}) => {
  // Keep a book or year from the address selected even if no sermon has it any more
  const bookCodes = new Set<BookCode>(facets.books)
  if (query.book) bookCodes.add(query.book)
  const books = BOOKS.filter((book) => bookCodes.has(book.code))
  const years = [...new Set([...facets.years, ...(query.year ? [query.year] : [])])].sort(
    (a, b) => b - a,
  )

  // The search box doesn't count: it stays in view when the filters are folded
  const activeCount = [
    query.series,
    query.speaker,
    query.service,
    query.book,
    query.chapter,
    query.year,
  ].filter(Boolean).length

  return (
    <SearchForm
      action="/sermons"
      aria-label="Search sermons"
      className="grid gap-x-6 gap-y-4 md:grid-cols-2 lg:grid-cols-3"
      // The results update as the fields change, and the fields follow the address (Back, Clear)
      live={{ current: sermonListPath(query, query.page) }}
      role="search"
    >
      <Field className="md:col-span-2 lg:col-span-3" htmlFor="sermon-q" label="Search">
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2" />
          <Input
            className={cn(fieldClass, 'rounded-[3px] pl-9 placeholder:text-navy/75 lg:h-7')}
            defaultValue={query.q}
            id="sermon-q"
            maxLength={100}
            name="q"
            placeholder={SEARCH_HINT}
            type="search"
          />
        </div>
      </Field>

      <FilterPanel activeCount={activeCount} defaultOpen={activeCount > 0}>
        <Field htmlFor="sermon-series" label="Series">
          <Select defaultValue={query.series ?? ''} id="sermon-series" name="series">
            <option value="">All series</option>
            {facets.series.map((series) => (
              <option key={series.id} value={series.slug}>
                {curlyQuotes(series.title)}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="sermon-speaker" label="Speaker">
          <Select defaultValue={query.speaker ?? ''} id="sermon-speaker" name="speaker">
            <option value="">All speakers</option>
            {facets.speakers.map((speaker) => (
              <option key={speaker.id} value={speaker.slug}>
                {curlyQuotes(speaker.name)}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="sermon-service" label="Service">
          <Select defaultValue={query.service ?? ''} id="sermon-service" name="service">
            <option value="">All services</option>
            {SERVICES.map(({ label, value }) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="sermon-book" label="Book of the Bible">
          <Select
            className={row2Class}
            defaultValue={query.book ?? ''}
            id="sermon-book"
            name="book"
          >
            <option value="">All books</option>
            {books.map((book) => (
              <option key={book.code} value={book.code}>
                {book.name}
              </option>
            ))}
          </Select>
        </Field>

        <div className="grid grid-cols-2 gap-x-4 lg:grid-cols-[10.125rem_7.125rem] lg:gap-x-5">
          <Field htmlFor="sermon-chapter" label="Chapter">
            <Input
              aria-describedby="sermon-chapter-hint"
              className={cn(fieldClass, row2Class)}
              defaultValue={query.chapter}
              id="sermon-chapter"
              inputMode="numeric"
              max={150}
              min={1}
              name="chapter"
              type="number"
            />
            <span className="sr-only" id="sermon-chapter-hint">
              Used with a book
            </span>
          </Field>

          <Field htmlFor="sermon-year" label="Year">
            <Select
              className={row2Class}
              defaultValue={query.year ?? ''}
              id="sermon-year"
              name="year"
            >
              <option value="">All years</option>
              {years.map((year) => (
                <option key={year} value={year}>
                  {year}
                </option>
              ))}
            </Select>
          </Field>
        </div>

        {/* A new search keeps the order; Clear goes back to newest first */}
        {query.sort && <input name="sort" type="hidden" value={query.sort} />}

        <div className="flex items-end gap-4 md:col-span-2 lg:col-span-1">
          {/* 30px tall from lg, as the fields beside them are (lg:min-h-0 lifts the button's own 32px minimum) */}
          <Button
            className="h-11 flex-1 lg:h-[1.875rem] lg:min-h-0 lg:w-[6.5rem] lg:flex-none"
            type="submit"
            variant="navy"
          >
            Search
          </Button>
          <Button
            asChild
            className="h-11 flex-1 lg:h-[1.875rem] lg:min-h-0 lg:w-[6.5rem] lg:flex-none"
            variant="white"
          >
            {/* A plain link, as Next.js' Link would navigate too: SearchForm clears the form and updates the list itself */}
            {/* eslint-disable-next-line @next/next/no-html-link-for-pages */}
            <a data-search-clear href="/sermons">
              Clear
            </a>
          </Button>
        </div>
      </FilterPanel>
    </SearchForm>
  )
}
