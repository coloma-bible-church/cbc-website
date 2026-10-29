'use client'
import Form, { type FormProps } from 'next/form'
import { useRouter } from 'next/navigation'
import React from 'react'

/** Where a search form goes, leaving out the fields that are empty */
export function searchAddress(
  form: HTMLFormElement,
  action: string,
  submitter?: HTMLElement | null,
): string {
  const params = new URLSearchParams()
  for (const [name, value] of new FormData(form, submitter)) {
    const text = typeof value === 'string' ? value.trim() : ''
    if (text) params.append(name, text)
  }
  const search = params.toString()
  return search ? `${action}?${search}` : action
}

/**
 * A search form (next/form, so its page is prefetched) whose address leaves out the empty fields.
 * Without JavaScript the browser sends every field, and the page redirects to the address without
 * the empty ones.
 */
export const SearchForm: React.FC<
  Omit<FormProps, 'action' | 'onSubmit' | 'replace' | 'scroll'> & { action: string }
> = ({ action, ...props }) => {
  const router = useRouter()
  return (
    <Form
      {...props}
      action={action}
      onSubmit={(event) => {
        event.preventDefault()
        const { submitter } = event.nativeEvent as SubmitEvent
        router.push(searchAddress(event.currentTarget, action, submitter))
      }}
    />
  )
}
