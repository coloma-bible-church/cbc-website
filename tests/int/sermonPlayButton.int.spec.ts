import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SermonPlayButton } from '@/components/Sermons/SermonPlayButton'

const button = (src?: string) =>
  render(createElement(SermonPlayButton, { href: '/sermons/grace', src, title: 'Grace' }))

describe('a sermon’s play button', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'Audio',
      class {
        preload = ''
        src = ''
        addEventListener = vi.fn()
        pause = vi.fn()
        play = vi.fn().mockResolvedValue(undefined)
      },
    )
  })
  afterEach(() => {
    cleanup()
    vi.unstubAllGlobals()
  })

  it('plays the sermon, named for it, and says Pause once it does', () => {
    button('/sermons/audio/abc.mp3')
    fireEvent.click(screen.getByRole('button', { name: 'Play Grace' }))
    expect(screen.getByRole('button', { name: 'Pause Grace' })).toBeTruthy()
  })

  it('shows nothing that looks playable without a recording', () => {
    const { container } = button()
    expect(screen.queryByRole('button')).toBeNull()
    expect(container.querySelector('a')).toBeNull()
  })
})
