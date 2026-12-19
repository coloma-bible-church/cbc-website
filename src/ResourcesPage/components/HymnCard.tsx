'use client'

import { Music } from 'lucide-react'
import Image from 'next/image'
import React, { useEffect, useRef, useState } from 'react'

import { LinkArrowIcon } from '@/components/Icons'
import { cn } from '@/utilities/ui'

import type { ResourcesHymn } from '../types'
import { youtubeEmbedUrl } from '@/hymns/youtube'

/** YouTube's red play badge, drawn here: 58 x 41 with a white triangle */
const PlayBadge: React.FC = () => (
  <span
    aria-hidden="true"
    className="pointer-events-none absolute top-1/2 left-1/2 flex h-[2.5625rem] w-[3.625rem] -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-[0.7rem] bg-[#d9232a] transition-colors group-hover/play:bg-[#f03038] motion-reduce:transition-none"
  >
    <svg className="size-5 translate-x-px" viewBox="0 0 20 20">
      <path d="M5 2.5v15l13-7.5z" fill="#ffffff" />
    </svg>
  </span>
)

/**
 * One new hymn. With a YouTube video: its thumbnail, served through our own image optimizer so the
 * visitor's browser never talks to YouTube at load, and a play button that swaps in YouTube's
 * privacy-enhanced player only on a click. Without one, or if the thumbnail can't load, a quiet
 * title-only panel.
 */
export const HymnCard: React.FC<{ hymn: ResourcesHymn; className?: string }> = ({
  hymn,
  className,
}) => {
  const { title, video } = hymn
  const [playing, setPlaying] = useState(false)
  const [thumbFailed, setThumbFailed] = useState(false)
  const frame = useRef<HTMLIFrameElement>(null)

  useEffect(() => {
    if (playing) frame.current?.focus()
  }, [playing])

  const link = video && (
    <a
      className="mt-1 inline-flex items-center gap-1 py-2 text-sm text-white/80 underline underline-offset-4 hover:text-white"
      href={video.url}
      rel="noopener noreferrer"
      target="_blank"
    >
      Watch on YouTube
      <LinkArrowIcon size={10} />
      <span className="sr-only">(opens in a new tab)</span>
    </a>
  )

  if (!video || (thumbFailed && !playing)) {
    return (
      <figure className={cn('text-center', className)}>
        <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-sm border border-white/20 bg-white/10 px-6">
          <Music aria-hidden="true" className="size-8 text-white/60" />
          <p className="line-clamp-3 text-lead font-heading font-semibold text-balance text-white md:text-lg lg:text-h3">
            {title}
          </p>
        </div>
        {link}
      </figure>
    )
  }

  const embed = youtubeEmbedUrl(video.id)
  return (
    <figure className={cn('text-center', className)}>
      <div className="relative aspect-video rounded-sm bg-black/40">
        {playing && embed ? (
          <iframe
            allow="autoplay; encrypted-media; picture-in-picture; fullscreen"
            allowFullScreen
            className="absolute inset-0 size-full rounded-sm border-0"
            loading="lazy"
            ref={frame}
            referrerPolicy="strict-origin-when-cross-origin"
            src={embed}
            title={`${title} (YouTube video)`}
          />
        ) : (
          <button
            aria-label={`Play “${title}”`}
            className="group/play absolute inset-0 block size-full cursor-pointer overflow-hidden rounded-sm"
            onClick={() => setPlaying(true)}
            type="button"
          >
            <Image
              alt=""
              className="object-cover transition group-hover/play:brightness-110 motion-reduce:transition-none"
              fill
              onError={() => setThumbFailed(true)}
              quality={75}
              sizes="(min-width: 64rem) 24rem, (min-width: 48rem) 33vw, 30rem"
              src={video.thumbnailUrl}
            />
            <PlayBadge />
          </button>
        )}
      </div>
      <figcaption className="mt-4 text-body-sm font-semibold">{title}</figcaption>
      {link}
    </figure>
  )
}
