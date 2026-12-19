import Link from '@/components/Link'
import React from 'react'

/**
 * What a numbered list says on a page past its last one (?page=9 of 4, say, from an old link or a
 * list that has since shrunk): "There are no more sermons after page 4. Back to the first page",
 * the same for every list
 */
export const PastLastPage: React.FC<{
  /** What the list holds, plural: "sermons", "bulletins" */
  noun: string
  /** The list's last page */
  lastPage: number
  /** The list's first page, as its address */
  firstPage: string
}> = ({ firstPage, lastPage, noun }) => (
  <p>
    There are no more {noun} after page {lastPage}.{' '}
    <Link className="underline" href={firstPage}>
      Back to the first page
    </Link>
  </p>
)
