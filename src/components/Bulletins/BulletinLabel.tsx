import React from 'react'

import type { BulletinSummary } from '@/bulletins/queries'

/**
 * What a link to a bulletin's PDF says, wherever one is (the home page, Resources, the Bulletins
 * page): its name, "Sunday, December 13, 2026", the same as in the admin, then "bulletin (PDF)"
 * for screen readers, which the picture beside it says to everyone else. The name is a <time> of
 * the Sunday where the page knows it. The space between the two is outside the hidden words, so
 * the link's name keeps it however it's worked out. Style it with the element around it.
 */
export const BulletinLabel: React.FC<{
  bulletin: Pick<BulletinSummary, 'title'> & Partial<Pick<BulletinSummary, 'sunday'>>
}> = ({ bulletin: { title, sunday } }) => (
  <>
    {sunday ? <time dateTime={sunday}>{title}</time> : title}{' '}
    <span className="sr-only">bulletin (PDF)</span>
  </>
)
