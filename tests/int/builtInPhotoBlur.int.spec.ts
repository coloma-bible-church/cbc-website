import { cleanup, render } from '@testing-library/react'
import type { StaticImageData } from 'next/image'
import { imageConfigDefault } from 'next/dist/shared/lib/image-config'
import { ImageConfigContext } from 'next/dist/shared/lib/image-config-context.shared-runtime'
import { createElement, type ComponentProps } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { Media } from '@/components/Media'

afterEach(cleanup)

// A built-in photo as its static import gives it, with the blurred copy Next.js makes of it in the
// build
const photo: StaticImageData = {
  src: '/_next/static/media/hero.0a1b2c3d.jpg',
  width: 2400,
  height: 1600,
  blurDataURL: 'data:image/jpeg;base64,/9j/2wBDAAoHBwgHBgoICAgLCgoLDhgQDg0NDh0VFhEYIx8lJCIf',
  blurWidth: 8,
  blurHeight: 5,
}

/** The <img> Media draws, with the qualities next.config.ts allows */
function renderMedia(props: ComponentProps<typeof Media>) {
  const { container } = render(
    createElement(
      ImageConfigContext.Provider,
      { value: { ...imageConfigDefault, qualities: [75, 100] } },
      createElement(Media, props),
    ),
  )
  return container.querySelector('img')!
}

describe('a built-in photo while it loads', () => {
  it('shows a blur of itself', () => {
    const img = renderMedia({ src: photo, fill: true })
    expect(img.getAttribute('style')).toContain(photo.blurDataURL)
  })

  it('shows nothing when the build made no blur of it, as for an SVG', () => {
    const img = renderMedia({
      src: { src: '/_next/static/media/mark.0a1b2c3d.svg', width: 120, height: 120 },
    })
    expect(img.getAttribute('src')).toContain('mark.0a1b2c3d.svg')
    expect(img.getAttribute('style') ?? '').not.toContain('background-image')
  })
})
