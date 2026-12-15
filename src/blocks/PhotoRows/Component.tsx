import React from 'react'

import { ServiceRows } from '@/AboutPage/components/ServiceRows'
import type { PhotoRowsBlock as PhotoRowsFields } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'

/** Rows of a photo beside a heading and a few lines, drawn as the About page's services */
export const PhotoRowsBlock: React.FC<{ block: PhotoRowsFields; id: string }> = ({ block, id }) => (
  <ServiceRows
    heading={block.heading?.trim() || null}
    id={id}
    services={(block.rows ?? []).map((row) => ({
      name: row.heading,
      time: row.detail?.trim() ?? '',
      lines: (row.lines ?? []).flatMap(({ text }) => (text?.trim() ? [text.trim()] : [])),
      // A photo taken out of Media leaves its row without one until another is chosen
      photo: mediaPhoto(row.photo) ?? { alt: '' },
    }))}
  />
)
