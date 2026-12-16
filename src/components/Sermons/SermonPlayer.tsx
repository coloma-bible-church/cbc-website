import { Download } from 'lucide-react'
import React from 'react'

import type { SermonAudio } from '@/payload-types'
import { formatDuration, sermonAudioPath, storedFileURL } from '@/sermons/urls'
import { cn } from '@/utilities/ui'
import { formatFileSize } from './format'

/** The recording's player and a download link, or a note when there's no recording */
export const SermonPlayer: React.FC<{
  audio?: SermonAudio | number | null
  className?: string
  title: string
}> = ({ audio, className, title }) => {
  if (!audio || typeof audio !== 'object' || !audio.url) {
    return (
      <p className={cn('text-sm text-muted-foreground', className)}>
        There’s no recording of this sermon.
      </p>
    )
  }

  // The site's own address for the file, which keeps working if recordings move. ?download has it
  // sent as an attachment, as the download attribute only works on this site. A recording has no
  // address until the site gives it a public id as it starts, so until then it can only be played.
  const path = sermonAudioPath(audio)
  const download = path && `${path}?download`
  // "Download Audio", as in the sermon lists, then what the file is: "(MP3, 45 min, 30 MB)"
  const format = /\.m4a$/i.test(audio.filename ?? '') ? 'M4A' : 'MP3'
  const details = [format, formatDuration(audio.duration), formatFileSize(audio.filesize)]
    .filter(Boolean)
    .join(', ')

  return (
    <div className={cn('border border-navy/15 bg-white p-4', className)}>
      {/* preload="none": recordings are large, and most visitors only read the page */}
      <audio
        aria-label={`Recording of ${title}`}
        className="w-full"
        controls
        preload="none"
        src={storedFileURL(audio.url)}
      >
        {download && <a href={download}>Download the recording</a>}
      </audio>
      {download && (
        <p className="mt-3 text-sm">
          <a className="inline-flex items-center gap-1 underline" download href={download}>
            <Download aria-hidden="true" className="size-4" />
            Download Audio
          </a>
          <span className="text-muted-foreground"> ({details})</span>
        </p>
      )}
    </div>
  )
}
