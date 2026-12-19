'use client'
import { SelectInput, useField, useFormFields } from '@payloadcms/ui'
import type { TextFieldClientProps } from 'payload'
import React, { useMemo } from 'react'

import { FieldWarning } from '@/fields/FieldWarning'
import type { WeeklyServices } from '@/google/weeklyServices'
import {
  resolvePickedRows,
  SERVICE_PICKER_PLACEHOLDER,
  serviceOptions,
  serviceProblem,
  serviceWarnings,
} from './servicePicker'

/**
 * Every row's service in the list at `arrayPath` ("services"), as the form has them now, so a row
 * is looked up beside the others, as the pages do. The rows are read as one string, so the form
 * redraws a row only when a pick changes.
 */
export function useServiceKeys(arrayPath: string): (string | null)[] {
  const joined = useFormFields(([fields]) => {
    const list = fields[arrayPath]
    const count =
      list?.rows?.length ?? (typeof list?.value === 'number' ? (list.value as number) : 0)
    const keys = Array.from({ length: count }, (_, index) => {
      const value = fields[`${arrayPath}.${index}.calendarService`]?.value
      return typeof value === 'string' ? value : null
    })
    return JSON.stringify(keys)
  })
  return useMemo(() => JSON.parse(joined) as (string | null)[], [joined])
}

/**
 * The list an About service row picks its weekly service from, written as the pages write them
 * ("Morning Worship · Sun 11:00 am"), keeping the service's key. Under it, as soon as a pick is
 * made: what would stop the page being published (until a publish shows it as the field's error),
 * what the calendar calls the service now, and where the list came from when the calendar can't
 * be read. `weekly` is what the website read of the calendar as the form opened
 * (./CalendarServiceAdmin).
 */
export const CalendarServiceSelect: React.FC<TextFieldClientProps & { weekly: WeeklyServices }> = ({
  field,
  path: pathFromProps,
  readOnly,
  weekly,
}) => {
  const { disabled, path, setValue, showError, value } = useField<string | null>({
    potentiallyStalePath: pathFromProps,
  })
  // "services.2.calendarService": the list's path, and the row's place in it
  const segments = path.split('.')
  const index = Number(segments.at(-2))
  const keys = useServiceKeys(segments.slice(0, -2).join('.'))
  const inList = Number.isInteger(index) && index >= 0 && index < keys.length
  // This row's pick as the field has it, beside the others'
  const picks = inList ? keys.map((key, at) => (at === index ? (value ?? null) : key)) : [value]
  const row = resolvePickedRows(picks, weekly)[inList ? index : 0]
  const problem = showError ? undefined : serviceProblem(row)
  const notes = [problem, ...serviceWarnings(row, weekly)].filter(Boolean).join(' ')
  return (
    <SelectInput
      AfterInput={<FieldWarning message={notes || undefined} />}
      description={field.admin?.description}
      isClearable={false}
      label={field.label || undefined}
      name={field.name}
      onChange={(option) => {
        if (option && !Array.isArray(option)) setValue(option.value)
      }}
      options={serviceOptions(weekly, value)}
      path={path}
      placeholder={SERVICE_PICKER_PLACEHOLDER}
      readOnly={readOnly || disabled}
      // Needed once there's a list to pick from (validateCalendarService)
      required={weekly.source !== 'none'}
      showError={showError}
      value={value ?? undefined}
    />
  )
}
