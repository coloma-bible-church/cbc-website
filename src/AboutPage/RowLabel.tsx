'use client'
import { RowLabelProps, useRowLabel } from '@payloadcms/ui'

import { serviceRowLabel, type SiteService } from './siteServices'

/**
 * "Sunday School: Sunday, 9:45 am" for each service, with the day and time from Site settings
 * (`services`, from ./SiteServiceAdmin); a row without one says to pick its service
 */
export const ServiceRowLabel: React.FC<{ services: SiteService[] }> = ({ services }) => {
  const { data, rowNumber } = useRowLabel<{ name?: string | null; service?: string | null }>()
  return (
    <div>
      {serviceRowLabel(data, services, rowNumber !== undefined ? rowNumber + 1 : undefined)}
    </div>
  )
}

/** The section's title, for each part of "What we believe" */
export const ArticleRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ title?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.title || `Section${number}`}</div>
}

/** The line itself, for each line of a service's description */
export const LineRowLabel: React.FC<RowLabelProps> = () => {
  const { data, rowNumber } = useRowLabel<{ text?: string | null }>()
  const number = rowNumber !== undefined ? ` ${rowNumber + 1}` : ''
  return <div>{data?.text || `Line${number}`}</div>
}
