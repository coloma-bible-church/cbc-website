'use client'

import { MenuIcon, XIcon } from 'lucide-react'
import Link from 'next/link'
import React, { useCallback, useEffect, useId, useRef, useState } from 'react'

import { Logo } from '@/components/Logo/Logo'
import { SITE_NAME } from '@/utilities/siteName'
import { HeaderNav } from './Nav'
import type { NavLink } from './navLinks'

// Where the header shows its links in a row instead (the lg breakpoint, globals.css)
const WIDE = '(min-width: 64rem)'

const FOCUSABLE = 'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'

/** Keeps Tab and Shift+Tab inside the open menu, going round from the last item to the first */
function keepFocusIn(panel: HTMLElement, event: KeyboardEvent) {
  const items = Array.from(panel.querySelectorAll<HTMLElement>(FOCUSABLE))
  if (!items.length) return
  const first = items[0]
  const last = items[items.length - 1]
  const active = document.activeElement
  if (!panel.contains(active)) {
    event.preventDefault()
    first.focus()
  } else if (event.shiftKey && active === first) {
    event.preventDefault()
    last.focus()
  } else if (!event.shiftKey && active === last) {
    event.preventDefault()
    first.focus()
  }
}

/**
 * The phone and tablet menu: a ☰ button that opens the links over the whole page, in navy. Escape
 * or the close button shuts it and puts the keyboard back on the ☰ button; while it's open, Tab
 * stays inside it and the page behind doesn't scroll.
 */
export const MobileMenu: React.FC<{ links: NavLink[]; pathname: string | null }> = ({
  links,
  pathname,
}) => {
  const [open, setOpen] = useState(false)
  // Browser Back, or any other change of page, would leave the menu over the new page: shut it
  const [menuPath, setMenuPath] = useState(pathname)
  if (menuPath !== pathname) {
    setMenuPath(pathname)
    setOpen(false)
  }
  const openButton = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const panelId = useId()

  const close = useCallback(() => {
    setOpen(false)
    openButton.current?.focus()
  }, [])

  useEffect(() => {
    if (!open || !panel.current) return
    const menu = panel.current
    menu.querySelector<HTMLElement>('[data-autofocus]')?.focus()

    const root = document.documentElement
    const overflow = root.style.overflow
    root.style.overflow = 'hidden'

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        close()
      } else if (event.key === 'Tab') {
        keepFocusIn(menu, event)
      }
    }
    document.addEventListener('keydown', onKeyDown)

    // Widening the window past the phone layout hides the menu, so close it
    const wide = typeof window.matchMedia === 'function' ? window.matchMedia(WIDE) : null
    const onWide = (event: MediaQueryListEvent) => {
      if (event.matches) close()
    }
    wide?.addEventListener('change', onWide)

    return () => {
      root.style.overflow = overflow
      document.removeEventListener('keydown', onKeyDown)
      wide?.removeEventListener('change', onWide)
    }
  }, [open, close])

  return (
    <>
      <button
        aria-controls={panelId}
        aria-expanded={open}
        className="-mr-2 inline-flex size-11 items-center justify-center lg:hidden"
        onClick={() => setOpen(true)}
        ref={openButton}
        type="button"
      >
        <MenuIcon aria-hidden className="size-7" strokeWidth={2} />
        <span className="sr-only">Menu</span>
      </button>

      <div
        aria-label="Menu"
        aria-modal="true"
        className="band-navy fixed inset-0 z-50 flex flex-col overflow-y-auto bg-navy pb-10 text-white lg:hidden"
        hidden={!open}
        id={panelId}
        ref={panel}
        role="dialog"
      >
        {/* Where the header's logo and ☰ button are, so the close button is under the thumb */}
        <div className="container flex h-header shrink-0 items-center justify-between">
          <Link aria-label={`${SITE_NAME} home`} href="/" onClick={() => setOpen(false)}>
            <Logo alt="" className="h-[58px]" variant="white" />
          </Link>
          <button
            className="-mr-2 inline-flex size-11 items-center justify-center"
            data-autofocus
            onClick={close}
            type="button"
          >
            <XIcon aria-hidden className="size-7" strokeWidth={2} />
            <span className="sr-only">Close menu</span>
          </button>
        </div>
        <HeaderNav
          className="container mt-4"
          linkClassName="flex min-h-14 items-center text-h3"
          links={links}
          listClassName="divide-y divide-white/15 border-y border-white/15"
          onNavigate={() => setOpen(false)}
          pathname={pathname}
        />
      </div>
    </>
  )
}
