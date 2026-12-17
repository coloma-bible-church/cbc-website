// The admin's parts of an About service that show Site settings' services: they read Site settings
// on the server as the form opens, and hand the services to the parts in the browser.
import type { PayloadRequest, TextFieldServerProps } from 'payload'
import React from 'react'

import { ServiceRowLabel } from './RowLabel'
import { loadSiteServices } from './siteServices'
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
