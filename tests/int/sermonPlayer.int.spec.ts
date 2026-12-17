import { cleanup, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { SermonPlayer } from '@/components/Sermons/SermonPlayer'
import type { SermonAudio } from '@/payload-types'

const recording: SermonAudio = {
  id: 7,
  publicId: '0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e',
  filename: 'Sermon 3.mp3',
  mimeType: 'audio/mpeg',
  filesize: 40_000_000,
  duration: 2700,
  url: 'https://staudabc123.blob.core.windows.net/sermons/Sermon 3.mp3',
  updatedAt: '2024-03-10T16:00:00.000Z',
  createdAt: '2024-03-10T16:00:00.000Z',
}

const player = (audio: SermonAudio) =>
  render(createElement(SermonPlayer, { audio, title: 'Grace' })).container

describe('the sermon player', () => {
  afterEach(cleanup)

  it('plays the stored file, and downloads it through the site’s own address', () => {
    const page = player(recording)
    expect(page.querySelector('audio')?.getAttribute('src')).toBe(
      'https://staudabc123.blob.core.windows.net/sermons/Sermon%203.mp3',
    )
    // Made from the recording's public id, never its id
    const download = '/sermons/audio/0d9a4c6e-5b1f-4e2a-9c3d-4f5a6b7c8d9e.mp3?download'
    expect(screen.getByRole('link', { name: 'Download Audio' }).getAttribute('href')).toBe(download)
    expect([...page.querySelectorAll('a')].map((a) => a.getAttribute('href'))).toEqual([
      download,
      download,
    ])
  })

  it('says “Download Audio”, as the sermon lists do, then what the file is', () => {
    expect(player(recording).querySelector('p')?.textContent).toBe(
      'Download Audio (MP3, 45 min, 40 MB)',
    )
    // The format is all there is to say of a file without its length or size
    const m4a = { ...recording, filename: 'Sermon 3.m4a', duration: null, filesize: null }
    expect(player(m4a).querySelector('p')?.textContent).toBe('Download Audio (M4A)')
  })

  it('only plays a recording that has no public id yet, which has no address', () => {
    const page = player({ ...recording, publicId: null })
    expect(page.querySelector('audio')?.getAttribute('src')).toBe(
      'https://staudabc123.blob.core.windows.net/sermons/Sermon%203.mp3',
    )
    expect(page.querySelectorAll('a')).toHaveLength(0)
    expect(page.textContent).not.toContain('Download')
  })
})
