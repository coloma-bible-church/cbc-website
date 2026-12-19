'use client'
import Form, { type FormProps } from 'next/form'
import { useRouter } from 'next/navigation'
import React, { useEffect, useLayoutEffect, useRef } from 'react'

import { useLiveSearch } from './LiveResults'
import { createLiveSearch, type LiveSearch } from './liveSearch'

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

/** Sets the form's fields to what an address searches for (the order, a hidden field, is the page's) */
export function fillFromAddress(form: HTMLFormElement, address: string) {
  const params = new URL(address, 'http://localhost').searchParams
  for (const element of Array.from(form.elements)) {
    if (
      !(element instanceof HTMLInputElement || element instanceof HTMLSelectElement) ||
      !element.name ||
      element.type === 'hidden' ||
      element.type === 'submit'
    )
      continue
    let value = params.get(element.name) ?? ''
    // A value the select has no option for (a speaker who's gone) shows its "All" option
    if (
      element instanceof HTMLSelectElement &&
      ![...element.options].some((o) => o.value === value)
    )
      value = ''
    if (element.value !== value) element.value = value
  }
}

/**
 * A search form whose address leaves out the empty fields, which it goes to with Next.js' router.
 * Without JavaScript the browser sends every field, and the page redirects to the address without
 * the empty ones. It's next/form with its prefetch turned off, like the site's links
 * (src/components/Link): prefetching the results page only cost the server a render, and made no
 * search faster.
 *
 * With `live`, the results also update as the form changes: after a pause in typing, at once for
 * the other fields, and at once for a button marked `data-search-clear` (which empties the fields
 * too). Each update replaces the address without scrolling, so the page doesn't jump. `live.current`
 * is the address the page shows: when it changes for another reason (Back, a link), the fields
 * follow it.
 */
export const SearchForm: React.FC<
  Omit<FormProps, 'action' | 'onSubmit' | 'prefetch' | 'replace' | 'scroll'> & {
    action: string
    live?: { current: string }
  }
> = ({ action, live, ...props }) => {
  const router = useRouter()
  const formRef = useRef<HTMLFormElement>(null)
  const loading = useLiveSearch()
  const start = loading?.start
  const pending = loading?.pending ?? false
  const current = live?.current
  const controller = useRef<LiveSearch | null>(null)
  // Where the form was in the window (from its top) when an update was asked for
  const formTop = useRef<number | undefined>(undefined)
  // The address the fields were last set from (the page's own, to start with)
  const filled = useRef(current)

  const rememberPlace = () => {
    const form = formRef.current
    if (form) formTop.current = form.getBoundingClientRect().top
  }

  const getController = () => {
    controller.current ??= createLiveSearch({
      current: current ?? action,
      navigate: (address) => {
        rememberPlace()
        const go = () => router.replace(address, { scroll: false })
        if (start) start(go)
        else go()
      },
    })
    return controller.current
  }

  // The Latest sermon band above the form comes and goes with the search: keep the form where it
  // was on the screen, so the page doesn't jump under the visitor's caret. Measured in the window,
  // so a browser that already kept its place (scroll anchoring) leaves nothing more to do.
  useLayoutEffect(() => {
    const form = formRef.current
    const before = formTop.current
    formTop.current = undefined
    if (!form || before === undefined) return
    const moved = form.getBoundingClientRect().top - before
    if (moved) window.scrollBy(0, moved)
  }, [current])

  useEffect(() => {
    // Back and Forward: stop what's waiting or on its way, so the fields follow the address
    const back = () => controller.current?.reset()
    window.addEventListener('popstate', back)
    return () => window.removeEventListener('popstate', back)
  }, [])

  useEffect(() => {
    // The page's first address is already in the fields (which may have been typed in since)
    if (current === undefined || current === filled.current) return
    filled.current = current
    const form = formRef.current
    if (form && getController().shown(current)) fillFromAddress(form, current)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current])

  useEffect(() => {
    if (!pending) {
      controller.current?.settled()
      formTop.current = undefined
    }
  }, [pending])

  useEffect(() => () => controller.current?.dispose(), [])

  const changed = (form: HTMLFormElement, target: EventTarget) => {
    if (!live || !(target instanceof HTMLInputElement || target instanceof HTMLSelectElement))
      return
    // The search box waits for a pause in typing; the other fields update at once
    getController().change(() => searchAddress(form, action), target.name !== 'q')
  }

  return (
    <Form
      {...props}
      action={action}
      prefetch={false}
      onChange={(event) => {
        if ((event.nativeEvent as InputEvent).isComposing) return
        changed(event.currentTarget, event.target)
      }}
      onCompositionEnd={(event) => changed(event.currentTarget, event.target)}
      onClick={(event) => {
        if (!live || !(event.target instanceof Element)) return
        if (!event.target.closest('[data-search-clear]')) return
        // Leave a click that opens the link elsewhere to the browser
        if (event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
        event.preventDefault()
        fillFromAddress(event.currentTarget, action)
        getController().flush(action)
      }}
      onSubmit={(event) => {
        event.preventDefault()
        const { submitter } = event.nativeEvent as SubmitEvent
        const address = searchAddress(event.currentTarget, action, submitter)
        const go = () => router.push(address, { scroll: !live })
        if (live) {
          rememberPlace()
          getController().adopt(address)
          if (start) start(go)
          else go()
        } else go()
      }}
      ref={formRef}
    />
  )
}
