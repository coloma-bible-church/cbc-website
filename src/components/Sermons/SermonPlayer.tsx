import React from 'react'

import type { SermonAudio } from '@/payload-types'
import { fileInUse } from '@/sermons/sound/inUse'
import { sermonAudioPath, storedFileURL } from '@/sermons/urls'
import { fileDetails } from '@/utilities/fileDetails'
import { cn } from '@/utilities/ui'
import { DownloadAudioLink } from './DownloadAudioLink'
import { SermonListen } from './SermonListen'

/**
 * The recording's player (SermonListen: the same play button and controls as the now-playing bar,
 * on the same audio) and a download link, or a note when there's no recording
 */
export const SermonPlayer: React.FC<{
  audio?: SermonAudio | number | null
  className?: string
  /** The sermon's own page, which the now-playing bar links to */
  href?: string
  /** Who preached it, for the now-playing bar and the lock screen */
  speaker?: string | null
  title: string
}> = ({ audio, className, href, speaker, title }) => {
  if (!audio || typeof audio !== 'object' || !audio.url) {
    return (
      <p className={cn('text-sm text-muted-foreground', className)}>
        There’s no recording of this sermon.
      </p>
    )
  }

  // The site's own address for the file, which keeps working if recordings move. ?download has it
  // sent as an attachment, as the download attribute only works on this site. A recording has no
  // address until the site gives it a public id as it starts, so until then it can only be played,
  // from where it's stored.
  const path = sermonAudioPath(audio)
  // The cleaned-up copy, or the original
  const file = fileInUse(audio)
  const stored = storedFileURL(file.url)
  const download = path && `${path}?download`
  // "Download Audio", as in the sermon lists, then what the file is: "(MP3, 45 min, 30 MB)"
  const details = fileDetails({
    type: file.extension === '.m4a' ? 'M4A' : 'MP3',
    seconds: file.duration,
    bytes: file.filesize,
  })

  // Played from the site's address, as the cards play it, so the two share its remembered place
  // and are one sermon to the player; a recording without one yet plays from where it's stored
  const src = path ?? stored

  return (
    <div className={cn('border border-navy/15 bg-white p-4', className)}>
      {src && (
        <SermonListen
          download={download}
          fallback={stored ?? path}
          track={{ src, title, speaker, href, duration: file.duration }}
        />
      )}
      {download && (
        <p className="mt-3 text-sm">
          {/* The lists' link, its taller target below lg kept from adding to the line's height */}
          <DownloadAudioLink
            className="-my-3 lg:my-0"
            details={details}
            href={download}
            title={title}
          />
        </p>
      )}
    </div>
  )
}
