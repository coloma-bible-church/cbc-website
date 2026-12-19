import React from 'react'

import type { BulletinSummary } from '@/bulletins/queries'

/** "Sunday, " / "December 13," / " 2026": the weekday, the month with its day, and the year */
const NAME_PARTS = /^(.*?, )(\S+ \d{1,2},)(.*)$/

/**
 * A bulletin's name, "Sunday, December 13, 2026", the same as in the admin, as a <time> of its
 * Sunday. Where it wraps, it breaks after the weekday or the day, never between the month and its
 * day: "Sunday, / December 13, 2026", not "Sunday, December / 13, 2026". The words stay as they
 * are, so it reads and is found the same. A name in any other form is shown as it is.
 */
export const BulletinName: React.FC<{ bulletin: Pick<BulletinSummary, 'title' | 'sunday'> }> = ({
  bulletin: { title, sunday },
}) => {
  const parts = NAME_PARTS.exec(title)
  return (
    <time dateTime={sunday}>
      {parts ? (
        <>
          {parts[1]}
          <span className="whitespace-nowrap">{parts[2]}</span>
          {parts[3]}
        </>
      ) : (
        title
      )}
    </time>
  )
}

/**
 * What a link to a bulletin's PDF says, wherever one is (the home page, Resources, the Bulletins
 * page): its name (above), then "bulletin" for screen readers, which the picture beside it says
 * to everyone else. The space between the two is outside the hidden words, so the link's name
 * keeps it however it's worked out. Style it with the element around it. The link is a NewTabLink
 * with what="PDF", whose note ends its name.
 */
export const BulletinLabel: React.FC<{ bulletin: Pick<BulletinSummary, 'title' | 'sunday'> }> = ({
  bulletin,
}) => (
  <>
    <BulletinName bulletin={bulletin} /> <span className="sr-only">bulletin</span>
  </>
)
