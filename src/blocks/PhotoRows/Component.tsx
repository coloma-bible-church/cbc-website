import React from 'react'

import { PhotoRows } from '@/components/PhotoRows'
import type { PhotoRowsBlock as PhotoRowsFields } from '@/payload-types'
import { mediaPhoto } from '@/utilities/mediaPhoto'
import { curlyQuotes } from '@/utilities/typography'

/** Rows of a photo beside a heading and a few lines, drawn as the About page's services */
export const PhotoRowsBlock: React.FC<{ block: PhotoRowsFields; id: string }> = ({ block, id }) => (
  <PhotoRows
    heading={curlyQuotes(block.heading?.trim() ?? '') || null}
    id={id}
    rows={(block.rows ?? []).map((row) => ({
      name: curlyQuotes(row.heading),
      when: curlyQuotes(row.detail?.trim() ?? ''),
      lines: (row.lines ?? []).flatMap(({ text }) =>
        text?.trim() ? [curlyQuotes(text.trim())] : [],
      ),
      // A photo taken out of Media leaves its row without one until another is chosen
      photo: mediaPhoto(row.photo) ?? { alt: '' },
    }))}
  />
)
