import React, { Fragment } from 'react'

/**
 * The dot between two details on a line ("Sunday, December 6, 2026 · Morning worship"), the one
 * used wherever the site lines details up. Screen readers skip the dot and hear a comma instead, so
 * the details don't run together ("17 sermons, most recent December 6, 2026", not "17 sermonsmost
 * recent"). The space after it is outside both, so screen readers hear it too. A line never breaks
 * before a dot; it breaks after one unless `keepWithNext`.
 */
export const Dot: React.FC<{
  /** Keeps what follows on the dot's line, so it can't end up alone on the next one */
  keepWithNext?: boolean
}> = ({ keepWithNext }) => (
  <>
    <span className="sr-only">,</span>
    <span aria-hidden="true">{'\u00a0·'}</span>
    {keepWithNext ? '\u00a0' : ' '}
  </>
)

/**
 * Joins the parts of a line with a Dot, leaving out empty ones. A narrow line breaks after a dot,
 * never before one, and never before the last part, so it can't end up alone on a line ("45 min").
 */
export const dotted = (parts: React.ReactNode[]) => {
  const shown = parts.filter(Boolean)
  return shown.map((part, index) => (
    <Fragment key={index}>
      {index > 0 && <Dot keepWithNext={index === shown.length - 1} />}
      {part}
    </Fragment>
  ))
}
