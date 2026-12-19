import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'

import { ChangedFieldsCell } from '@/activity/ChangedFieldsCell'
import { activityCollection } from '@/activity/collection'
import { fieldList } from '@/activity/fieldList'

// Payload's own cell, as plain markup that shows what it was given
vi.mock('@payloadcms/ui', async () => {
  const { createElement: h } = await import('react')
  return {
    DefaultCell: ({ cellData }: { cellData?: unknown }) =>
      h('span', null, cellData === undefined ? '(none)' : JSON.stringify(cellData)),
  }
})

const cell = (cellData: unknown) =>
  renderToStaticMarkup(createElement(ChangedFieldsCell, { cellData } as never))

describe('the changed fields of an activity entry', () => {
  it('are listed by name, as the dashboard lists them', () => {
    expect(fieldList(['title', 'passages'])).toBe('title, passages')
    expect(fieldList([])).toBe('')
    expect(fieldList(null)).toBe('')
    expect(fieldList(undefined)).toBe('')
  })

  it('show in the Activity list as words, not as JSON', () => {
    const field = activityCollection([]).fields.find(
      (f) => 'name' in f && f.name === 'changedFields',
    )
    expect(field?.admin?.components).toEqual({
      Cell: '@/activity/ChangedFieldsCell#ChangedFieldsCell',
    })
    expect(cell(['title', 'passages'])).toBe('<span>&quot;title, passages&quot;</span>')
    // None changed, as when someone signs in: Payload's cell says so, as in its other columns
    expect(cell([])).toBe('<span>(none)</span>')
    expect(cell(null)).toBe('<span>(none)</span>')
  })
})
