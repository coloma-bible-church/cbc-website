'use client'

import React, { useRef, useState, useSyncExternalStore } from 'react'
import { flushSync } from 'react-dom'

import { Section } from '@/components/Section'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  CHECK_FIELDS,
  CONTACT_ENDPOINT,
  checkMessage,
  FIELD_NAMES,
  type FieldErrors,
  type FieldName,
  FORM_SECTION_ID,
  HONEYPOT,
  isResultCode,
  MAX_LENGTH,
  OFFLINE,
  readMessage,
  RESULTS,
  type ResultCode,
  TOKEN_FIELD,
} from '@/messages/form'
import { cn } from '@/utilities/ui'

type Status = { ok: boolean; text: string } | null

/** What the endpoint answers the form's JavaScript (src/messages/endpoint.ts) */
type Reply = { ok?: unknown; code?: unknown; errors?: unknown; token?: unknown }

const HEADING_ID = `${FORM_SECTION_ID}-heading`
const fieldId = (name: FieldName) => `contact-${name}`
const errorId = (name: FieldName) => `contact-${name}-error`

// White fields with navy text on the navy band, at least 44px tall. What marks a field to fix,
// and its words, are light coral (#ffb4a8), 7.9:1 on the navy.
const fieldClass = cn(
  'block min-h-11 w-full min-w-0 rounded-[3px] border-0 bg-white px-3 py-2 text-base text-navy',
  'aria-invalid:ring-[3px] aria-invalid:ring-[#ffb4a8]',
)

const subscribe = () => () => {}

/**
 * Whether React runs in the page. Until it does, and without JavaScript, the browser checks the
 * fields itself.
 */
const useEnhanced = () =>
  useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  )

/** The field errors in a reply, if any, keeping only the form's own fields */
function fieldErrors(errors: unknown): FieldErrors {
  if (!errors || typeof errors !== 'object') return {}
  const found: FieldErrors = {}
  for (const name of FIELD_NAMES) {
    const error = (errors as Record<string, unknown>)[name]
    if (typeof error === 'string') found[name] = error
  }
  return found
}

const Field: React.FC<{
  name: FieldName
  label: string
  error?: string
  className?: string
  children: React.ReactNode
}> = ({ name, label, error, className, children }) => (
  <div className={cn('grid content-start gap-2', className)}>
    <Label
      className="font-heading text-body-sm leading-snug font-semibold text-band-heading"
      htmlFor={fieldId(name)}
    >
      {label}
    </Label>
    {children}
    {error && (
      <p className="text-body-sm leading-snug font-semibold text-[#ffb4a8]" id={errorId(name)}>
        {error}
      </p>
    )}
  </div>
)

/**
 * The Contact page's form for sending a message. Without JavaScript it's an ordinary form: the
 * browser checks the fields, posts to the endpoint and comes back to the page, which says how it
 * went (`result`). With it, the form checks each field itself, marking what to fix beside it, and
 * sends without leaving the page. A robot that fills in the hidden field (HONEYPOT) or posts too
 * soon after the page was made (`token`) gets nowhere; see src/messages/endpoint.ts.
 */
export const ContactForm: React.FC<{ token: string; result?: ResultCode | null }> = ({
  token: pageToken,
  result = null,
}) => {
  const enhanced = useEnhanced()
  const [token, setToken] = useState(pageToken)
  const [errors, setErrors] = useState<FieldErrors>({})
  const [status, setStatus] = useState<Status>(
    result ? { ok: result === 'sent', text: RESULTS[result] } : null,
  )
  const [sending, setSending] = useState(false)
  const statusRef = useRef<HTMLDivElement>(null)

  /**
   * Says how it went, at the top of the form, which the page scrolls to (below the floating
   * header), and puts the focus in the first field to fix, if any
   */
  const show = (next: Status, found: FieldErrors = {}) => {
    // Emptied first, so the same words said again are announced again
    flushSync(() => setStatus(null))
    flushSync(() => {
      setStatus(next)
      setErrors(found)
    })
    statusRef.current?.scrollIntoView?.({ block: 'start' })
    const first = FIELD_NAMES.find((name) => found[name])
    if (first) document.getElementById(fieldId(first))?.focus({ preventScroll: true })
  }

  const onSubmit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (sending) return
    const form = event.currentTarget
    const data = new FormData(form)
    const found = checkMessage(readMessage((name) => data.get(name)))
    if (Object.keys(found).length) return show({ ok: false, text: CHECK_FIELDS }, found)

    const body = new URLSearchParams()
    for (const [name, value] of data) if (typeof value === 'string') body.append(name, value)
    setSending(true)
    let next: Status
    let marked: FieldErrors = {}
    try {
      const res = await fetch(CONTACT_ENDPOINT, {
        method: 'POST',
        headers: { Accept: 'application/json' },
        body,
      })
      const reply = (await res.json().catch(() => null)) as Reply | null
      if (res.ok && reply?.ok === true) {
        form.reset()
        next = { ok: true, text: RESULTS.sent }
      } else {
        // A new token, when the page's was too old or not the site's, so trying again works
        if (typeof reply?.token === 'string') setToken(reply.token)
        marked = fieldErrors(reply?.errors)
        const code: ResultCode =
          res.status === 429 ? 'busy' : isResultCode(reply?.code) ? reply.code : 'failed'
        next = { ok: false, text: Object.keys(marked).length ? CHECK_FIELDS : RESULTS[code] }
      }
    } catch {
      next = { ok: false, text: OFFLINE }
    }
    setSending(false)
    show(next, marked)
  }

  /** The id, name and problem of a field, as its input needs them */
  const fieldProps = (name: FieldName) => ({
    id: fieldId(name),
    name,
    maxLength: MAX_LENGTH[name],
    'aria-invalid': errors[name] ? true : undefined,
    'aria-describedby': errors[name] ? errorId(name) : undefined,
  })

  return (
    <Section aria-labelledby={HEADING_ID} band="navy" className="scroll-mt-20" id={FORM_SECTION_ID}>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)] lg:gap-16">
        <div>
          <h2 className="font-heading text-h2 font-semibold text-band-heading" id={HEADING_ID}>
            Send us a message
          </h2>
          <p className="mt-4 text-body leading-normal font-medium">
            Write to us here, and someone from the church will reply by email.
          </p>
          <p className="mt-4 text-body-sm leading-normal">
            We use your name, email address and phone number only to reply to you.
          </p>
        </div>

        <form
          action={CONTACT_ENDPOINT}
          method="post"
          // The form's own checks, which say what to fix beside each field, once it can make them
          noValidate={enhanced}
          onChange={(event) => {
            // Whichever field changed: its problem goes until the form is checked again
            const name = (event.nativeEvent.target as HTMLInputElement | null)?.name as FieldName
            if (errors[name]) setErrors(({ [name]: _fixed, ...rest }) => rest)
          }}
          onSubmit={onSubmit}
        >
          <div className="scroll-mt-32" ref={statusRef} role="status">
            {sending && <p className="sr-only">Sending your message…</p>}
            {status && (
              <p
                className={cn(
                  'mb-6 border-l-4 bg-white/10 py-4 pr-4 pl-5 text-body-sm leading-normal font-semibold',
                  status.ok ? 'border-accent' : 'border-[#ffb4a8]',
                )}
                data-testid="contact-form-status"
              >
                {status.text}
              </p>
            )}
          </div>

          <div className="grid gap-6 sm:grid-cols-2">
            <Field error={errors.name} label="Your name" name="name">
              <input
                autoComplete="name"
                className={fieldClass}
                required
                type="text"
                {...fieldProps('name')}
              />
            </Field>
            <Field error={errors.email} label="Your email address" name="email">
              <input
                autoComplete="email"
                className={fieldClass}
                inputMode="email"
                required
                spellCheck={false}
                type="email"
                {...fieldProps('email')}
              />
            </Field>
            <Field error={errors.phone} label="Phone number (optional)" name="phone">
              <input
                autoComplete="tel"
                className={fieldClass}
                // For a browser without JavaScript: at least 7 digits, as the website checks
                pattern="(?:\D*\d){7}.*"
                title="A phone number with its area code"
                type="tel"
                {...fieldProps('phone')}
              />
            </Field>
            <Field
              className="sm:col-span-2"
              error={errors.message}
              label="Your message"
              name="message"
            >
              <textarea
                className={cn(fieldClass, 'min-h-48 resize-y')}
                required
                rows={8}
                {...fieldProps('message')}
              />
            </Field>
          </div>

          {/* For robots only: off the screen, skipped by the keyboard and hidden from screen readers */}
          <div aria-hidden="true" className="absolute -left-[10000px] h-px w-px overflow-hidden">
            <label htmlFor="contact-hp-note">Leave this empty</label>
            <input
              autoComplete="off"
              id="contact-hp-note"
              name={HONEYPOT}
              tabIndex={-1}
              type="text"
            />
          </div>
          <input name={TOKEN_FIELD} type="hidden" value={token} />

          <Button
            aria-disabled={sending || undefined}
            className="mt-8 w-full sm:w-auto"
            size="lg"
            type="submit"
          >
            {sending ? 'Sending…' : 'Send message'}
          </Button>
        </form>
      </div>
    </Section>
  )
}
