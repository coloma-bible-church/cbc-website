import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { createElement } from 'react'
import { renderToString } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeAudio } from '../helpers/fakeAudio'

const SRC_A = '/sermons/audio/4f1c2b3a-1111-4222-8333-944455556666.mp3'
const SRC_B = '/sermons/audio/4f1c2b3a-1111-4222-8333-944455557777.mp3'

let ui: {
  NowPlaying: React.FC
  SkipToPlayer: React.FC
  SermonPlayButton: React.ComponentType<{
    duration: number
    href: string
    speaker: string
    src: string
    title: string
  }>
}

const page = () =>
  createElement(
    'div',
    null,
    createElement('a', { href: '#main-content' }, 'Skip to main content'),
    createElement(ui.SkipToPlayer),
    createElement(
      'main',
      { id: 'main-content', tabIndex: -1 },
      createElement(ui.SermonPlayButton, {
        duration: 100,
        href: '/sermons/a',
        speaker: 'Dan Smith',
        src: SRC_A,
        title: 'First Sermon',
      }),
      createElement(ui.SermonPlayButton, {
        duration: 100,
        href: '/sermons/b',
        speaker: 'Dan Smith',
        src: SRC_B,
        title: 'Second Sermon',
      }),
    ),
    createElement(ui.NowPlaying),
  )

const status = () => document.querySelector('[data-now-playing-announcer]')!
const skip = () => screen.queryByRole('link', { name: 'Skip to the sermon player' })

describe('the skip link to the now-playing bar', () => {
  beforeEach(async () => {
    vi.resetModules()
    localStorage.clear()
    vi.stubGlobal('Audio', FakeAudio)
    const [{ NowPlaying }, { SkipToPlayer }, { SermonPlayButton }] = await Promise.all([
      import('@/components/Sermons/NowPlaying'),
      import('@/components/Sermons/SkipToPlayer'),
      import('@/components/Sermons/SermonPlayButton'),
    ])
    ui = { NowPlaying, SkipToPlayer, SermonPlayButton } as typeof ui
  })
  afterEach(() => {
    cleanup()
    document.body.innerHTML = ''
    vi.restoreAllMocks()
    vi.unstubAllGlobals()
  })

  it('has no link, and says nothing, until a sermon plays', () => {
    expect(renderToString(createElement(ui.SkipToPlayer))).not.toContain('Skip to the sermon')
    render(page())
    expect(skip()).toBeNull()
    expect(status().textContent).toBe('')
  })

  it('appears with the bar, and moves the keyboard into it', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Play First Sermon' }))
    const link = skip()!
    expect(link.getAttribute('href')).toBe('#now-playing')
    const bar = screen.getByRole('region', { name: 'Now playing' })
    expect(bar.id).toBe('now-playing')
    expect(bar.getAttribute('tabindex')).toBe('-1')
    fireEvent.click(link)
    expect(document.activeElement).toBe(bar)
    // The link is the first thing after "Skip to main content"
    const links = screen.getAllByRole('link')
    expect(links[0].textContent).toBe('Skip to main content')
    expect(links[1]).toBe(link)
  })

  it('goes when the bar is closed', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Play First Sermon' }))
    fireEvent.click(
      within(screen.getByRole('region', { name: 'Now playing' })).getByRole('button', {
        name: 'Close player',
      }),
    )
    expect(skip()).toBeNull()
    expect(status().textContent).toBe('')
  })

  it('announces a sermon once as it starts, not on pause or resume, and the next one as it starts', () => {
    render(page())
    fireEvent.click(screen.getByRole('button', { name: 'Play First Sermon' }))
    expect(status().textContent).toBe('Now playing: First Sermon')
    const bar = within(screen.getByRole('region', { name: 'Now playing' }))
    fireEvent.click(bar.getByRole('button', { name: 'Pause First Sermon' }))
    expect(status().textContent).toBe('Now playing: First Sermon')
    act(() => {
      // Cleared by hand: only a change of text would be spoken again, so a re-set must not occur
      status().textContent = ''
    })
    fireEvent.click(bar.getByRole('button', { name: 'Play First Sermon' }))
    expect(status().textContent).toBe('')
    fireEvent.click(screen.getByRole('button', { name: 'Play Second Sermon' }))
    expect(status().textContent).toBe('Now playing: Second Sermon')
  })
})
