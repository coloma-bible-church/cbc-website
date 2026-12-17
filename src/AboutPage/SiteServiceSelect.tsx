'use client'
import { SelectInput, useField } from '@payloadcms/ui'
import type { TextFieldClientProps } from 'payload'
import React from 'react'

import {
  findSiteService,
  serviceChoice,
  serviceNote,
  serviceOption,
  type SiteService,
} from './siteServices'

/**
 * The list an About service picks its Site settings service from, by name with its day and time,
 * and under it the time the page shows. It keeps the service's row id. `services` are Site
 * settings' services as the form opened (./SiteServiceAdmin).
 */
export const SiteServiceSelect: React.FC<TextFieldClientProps & { services: SiteService[] }> = ({
  field,
  path: pathFromProps,
  readOnly,
  services,
}) => {
  const { disabled, path, setValue, showError, value } = useField<string | null>({
    potentiallyStalePath: pathFromProps,
  })
  const options = services.map((service) => ({ label: serviceOption(service), value: service.id }))
  // A service since deleted from Site settings is named, rather than shown as its id
  if (value && !findSiteService(services, value)) {
    options.push({ label: serviceChoice(services, value), value })
  }
  return (
    <SelectInput
      description={serviceNote(services, value)}
      isClearable={false}
      label={field.label || undefined}
      name={field.name}
      onChange={(option) => {
        if (option && !Array.isArray(option)) setValue(option.value)
      }}
      options={options}
      path={path}
      placeholder="Pick a service"
      readOnly={readOnly || disabled}
      required={field.required}
      showError={showError}
      value={value ?? undefined}
    />
  )
}
