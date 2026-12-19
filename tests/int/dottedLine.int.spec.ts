import { cleanup, render } from '@testing-library/react'
import { createElement, Fragment } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { dotted } from '@/components/Sermons/SermonCard'

const NBSP = '\u00a0'
const line = (parts: string[]) =>
  render(createElement(Fragment, null, ...dotted(parts))).container.textContent

describe('a line of parts joined by dots, as the sermon lists show', () => {
  afterEach(cleanup)

  it('breaks after a dot, but never before the last part', () => {
    // A space after each dot but the last, where a narrow line may break; none before a dot
    expect(line(['Sunday, October 25, 2026', 'Evening Worship', '45 min'])).toBe(
      `Sunday, October 25, 2026${NBSP}· Evening Worship${NBSP}·${NBSP}45 min`,
    )
  })

  it('leaves out empty parts', () => {
    expect(line(['Sunday, October 25, 2026', '', '45 min'])).toBe(
      `Sunday, October 25, 2026${NBSP}·${NBSP}45 min`,
    )
  })
})
