// The admin's parts of an About service that show Site settings' services: they read Site settings
// on the server as the form opens, and hand the services to the parts in the browser.
import {
  escapeDiffHTML,
  FieldDiffContainer,
  getHTMLDiffComponents,
  unescapeDiffHTML,
} from '@payloadcms/ui/rsc'
import type { PayloadRequest, TextFieldDiffServerComponent, TextFieldServerProps } from 'payload'
import React from 'react'

import { ServiceRowLabel } from './RowLabel'
import { loadSiteServices, serviceChoice } from './siteServices'
import { SiteServiceSelect } from './SiteServiceSelect'

/** The row's service, picked from Site settings' services */
export async function SiteServiceField({ clientField, path, readOnly, req }: TextFieldServerProps) {
  return (
    <SiteServiceSelect
      field={clientField}
      path={path}
      readOnly={readOnly}
      services={await loadSiteServices(req)}
    />
  )
}

/** Each service's label, with the day and time it gets from Site settings */
export async function SiteServiceRowLabel({ req }: { req: PayloadRequest }) {
  return <ServiceRowLabel services={await loadSiteServices(req)} />
}

/**
 * The row's service when comparing versions, named as in the list ("Sunday School (Sunday,
 * 9:45 am)") rather than by its id, as Payload shows a text field's change
 */
export const SiteServiceDiff: TextFieldDiffServerComponent = async ({
  comparisonValue,
  field,
  i18n,
  locale,
  nestingLevel,
  req,
  versionValue,
}) => {
  const services = await loadSiteServices(req)
  const html = (id: unknown) =>
    `<p>${escapeDiffHTML(serviceChoice(services, typeof id === 'string' ? id : null))}</p>`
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
