import { act, cleanup, fireEvent, render, screen } from '@testing-library/react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { SermonPlayButton } from '@/components/Sermons/SermonPlayButton'

const button = (src?: string) =>
  render(createElement(SermonPlayButton, { href: '/sermons/grace', src, title: 'Grace' }))

const fakeListeners: Record<string, () => void> = {}

describe('a sermon’s play button', () => {
  beforeEach(() => {
    vi.stubGlobal(
      'Audio',
      class {
        preload = ''
        src = ''
        addEventListener = (type: string, listener: () => void) => {
          fakeListeners[type] = listener
        }
        pause = () => fakeListeners.pause?.()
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

  it('plays one sermon at a time, and goes back to Play when it ends', () => {
    render(
      createElement('div', null, [
        createElement(SermonPlayButton, { href: '/a', key: 'a', src: '/a.mp3', title: 'A' }),
        createElement(SermonPlayButton, { href: '/b', key: 'b', src: '/b.mp3', title: 'B' }),
      ]),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Play A' }))
    fireEvent.click(screen.getByRole('button', { name: 'Play B' }))
    expect(screen.getByRole('button', { name: 'Pause B' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play A' })).toBeTruthy()
    act(() => fakeListeners.ended?.())
    expect(screen.getByRole('button', { name: 'Play A' })).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Play B' })).toBeTruthy()
  })

  it('is a link to the sermon’s player until the page is interactive', () => {
    const html = renderToString(
      createElement(SermonPlayButton, { href: '/sermons/grace', src: '/a.mp3', title: 'Grace' }),
    )
    expect(html).toContain('href="/sermons/grace#listen"')
    expect(html).toContain('Listen to Grace')
  })
})
