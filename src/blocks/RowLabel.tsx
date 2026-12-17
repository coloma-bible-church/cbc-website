'use client'
import { Pill, RowLabelProps, useRowLabel } from '@payloadcms/ui'

import './RowLabel.scss'

/**
 * A section's bar in a page's list of sections: its number and kind, as the admin shows them,
 * then its heading (or big word), so folded sections still say which is which. `kind` is the
 * section's name, from its config (src/blocks).
 */
export const SectionRowLabel: React.FC<RowLabelProps & { kind: string }> = ({ kind }) => {
  const { data, rowNumber } = useRowLabel<{ heading?: string | null; label?: string | null }>()
  const name = data?.heading?.trim() || data?.label?.trim()
  return (
    <>
      <span className="blocks-field__block-number">
        {String((rowNumber ?? 0) + 1).padStart(2, '0')}
      </span>
      <Pill className="blocks-field__block-pill" pillStyle="white" size="small">
        {kind}
      </Pill>
      {name && <span className="section-row-label__name">{name}</span>}
    </>
  )
}

/** The row's heading, for each of a Photo rows section's rows */
export const HeadingRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ heading?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.heading || `Row${number}`}</div>
}

/** The question itself, for each of a Questions and answers section's questions */
export const QuestionRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ title?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.title || `Question${number}`}</div>
}
