// The admin's parts of an About service row that show the church's weekly services: they read them
// on the server as the form opens (getWeeklyServices, the same list the pages show), and hand them
// to the parts in the browser, which look each row up as the editor picks (./servicePicker).
import {
  escapeDiffHTML,
  FieldDiffContainer,
  getHTMLDiffComponents,
  unescapeDiffHTML,
} from '@payloadcms/ui/rsc'
import type { TextFieldDiffServerComponent, TextFieldServerProps } from 'payload'
import React from 'react'

import { getWeeklyServices } from '@/google/weeklyServices'
import { CalendarServiceSelect } from './CalendarServiceSelect'
import { ServiceRowLabel } from './RowLabel'
import { pickedText } from './servicePicker'

/** The row's service, picked from the weekly services on the church's Google Calendar */
export async function CalendarServiceField({ clientField, path, readOnly }: TextFieldServerProps) {
  return (
    <CalendarServiceSelect
      field={clientField}
      path={path}
      readOnly={readOnly}
      weekly={await getWeeklyServices()}
    />
  )
}

/** Each row's label, with the title, day and time the page shows for it */
export async function CalendarServiceRowLabel() {
  return <ServiceRowLabel weekly={await getWeeklyServices()} />
}

/**
 * The row's service when comparing versions, named from what each version stored ("Morning
 * Worship · Sun 11:00 am") rather than as its key, without asking the calendar: a version shows
 * what was picked then
 */
export const CalendarServiceDiff: TextFieldDiffServerComponent = ({
  comparisonValue,
  field,
  i18n,
  locale,
  nestingLevel,
  versionValue,
}) => {
  const html = (value: unknown) => `<p>${escapeDiffHTML(pickedText(value))}</p>`
  const { From, To } = getHTMLDiffComponents({
    fromHTML: html(comparisonValue),
    postProcess: unescapeDiffHTML,
    toHTML: html(versionValue),
  })
  return (
    <FieldDiffContainer
      className="text-diff"
      From={From}
      i18n={i18n}
      label={{ label: field.label, locale }}
      nestingLevel={nestingLevel}
      To={To}
    />
  )
}
