'use client'
import { FieldDescription, SlugField } from '@payloadcms/ui'
import type { SlugFieldClientProps } from 'payload'
import React from 'react'

/** Payload's slug field (Unlock, Generate), with the help under it that its own leaves out */
export function AddressField(props: SlugFieldClientProps) {
  const { field, path } = props
  return (
    <div className="address-field">
      <SlugField {...props} />
      <FieldDescription description={field.admin?.description} path={path ?? field.name} />
    </div>
  )
}
