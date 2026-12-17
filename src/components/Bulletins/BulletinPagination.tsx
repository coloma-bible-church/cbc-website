import React from 'react'

import { bulletinsPath } from '@/bulletins/paths'
import { numberedPages, Pager } from '@/components/Pager'

/** Links to newer and older bulletins, as the sermon list's Previous and Next look */
export const BulletinPagination: React.FC<{ page: number; totalPages: number }> = ({
  page,
  totalPages,
}) => (
  <Pager
    className="mt-8"
    label="Pages of bulletins"
    {...numberedPages(page, totalPages, bulletinsPath, { previous: 'Newer', next: 'Older' })}
  />
)
