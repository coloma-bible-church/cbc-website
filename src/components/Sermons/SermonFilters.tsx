import Link from 'next/link'
import React from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { BOOKS, type BookCode } from '@/sermons/bible'
import { sermonListPath, type SermonFacets, type SermonQuery } from '@/sermons/queries'
import { SERVICES } from '@/sermons/services'
import { cn } from '@/utilities/ui'
import { SearchForm } from './SearchForm'

// Styled like the template's Input. Native selects, so the form works without JavaScript.
const selectClass =
  'border-input bg-background ring-ring/10 dark:ring-ring/20 outline-ring/50 dark:outline-ring/40 flex h-9 w-full min-w-0 rounded-md border px-3 py-1 text-base shadow-xs focus-visible:outline-1 focus-visible:ring-4 md:text-sm'

const Field: React.FC<{
  children: React.ReactNode
  className?: string
  htmlFor: string
  label: string
}> = ({ children, className, htmlFor, label }) => (
  <div className={cn('flex flex-col gap-2', className)}>
    <Label htmlFor={htmlFor}>{label}</Label>
    {children}
  </div>
)

/** The sermon search. A GET form: each search has its own address, without the empty fields. */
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

  return (
    <SearchForm
      action="/sermons"
      aria-label="Search sermons"
      className="grid grid-cols-2 gap-4 lg:grid-cols-6"
      // Starts afresh after each search, so the fields show what's searched (and Clear empties them)
      key={sermonListPath(query)}
      role="search"
    >
      <Field className="col-span-2 lg:col-span-6" htmlFor="sermon-q" label="Search">
        <Input
          defaultValue={query.q}
          id="sermon-q"
          maxLength={100}
          name="q"
          placeholder="Title, topic or passage, e.g. John 3:16"
          type="search"
        />
      </Field>

      <Field className="lg:col-span-2" htmlFor="sermon-series" label="Series">
        <select
          className={selectClass}
          defaultValue={query.series ?? ''}
          id="sermon-series"
          name="series"
        >
          <option value="">All series</option>
          {facets.series.map((series) => (
            <option key={series.id} value={series.slug}>
              {series.title}
            </option>
          ))}
        </select>
      </Field>

      <Field className="lg:col-span-2" htmlFor="sermon-speaker" label="Speaker">
        <select
          className={selectClass}
          defaultValue={query.speaker ?? ''}
          id="sermon-speaker"
          name="speaker"
        >
          <option value="">All speakers</option>
          {facets.speakers.map((speaker) => (
            <option key={speaker.id} value={speaker.slug}>
              {speaker.name}
            </option>
          ))}
        </select>
      </Field>

      <Field className="lg:col-span-2" htmlFor="sermon-service" label="Service">
        <select
          className={selectClass}
          defaultValue={query.service ?? ''}
          id="sermon-service"
          name="service"
        >
          <option value="">All services</option>
          {SERVICES.map(({ label, value }) => (
            <option key={value} value={value}>
              {label}
            </option>
          ))}
        </select>
      </Field>

      <Field className="lg:col-span-2" htmlFor="sermon-book" label="Book of the Bible">
        <select
          className={selectClass}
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
        </select>
      </Field>

      <Field htmlFor="sermon-chapter" label="Chapter">
        <Input
          aria-describedby="sermon-chapter-hint"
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
        <select
          className={selectClass}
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
        </select>
      </Field>

      {/* A new search keeps the order; Clear goes back to newest first */}
      {query.sort && <input name="sort" type="hidden" value={query.sort} />}

      <div className="col-span-2 flex items-end gap-2">
        <Button type="submit">Search</Button>
        <Button asChild variant="outline">
          <Link href="/sermons">Clear</Link>
        </Button>
      </div>
    </SearchForm>
  )
}
