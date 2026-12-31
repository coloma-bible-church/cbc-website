'use client'
import { LoadingOverlay, toast, useAuth } from '@payloadcms/ui'
import { usePathname } from 'next/navigation'
import React, { useEffect, useState } from 'react'

/** When Log out was chosen in this tab, in sessionStorage: kept through whole-page loads */
const KEY = 'cbc-logging-out-since'
/** How long to keep trying. A Log out longer ago than this is forgotten. */
export const KEEP_TRYING_MS = 60_000
const PAUSE_MS = 2_000
const STILL_SIGNED_IN =
  'You’re still signed in: the site didn’t answer. Try Log out again in a minute.'
/** Admin pages for people who aren't signed in, besides the sign-in page */
const SIGNED_OUT_PAGE = /^\/admin\/(create-first-user|forgot|logout-inactivity|reset)(\/|$)/

/** What Payload answers about whoever is signed in here, or undefined when it doesn't or won't */
const ask = (what: 'logout' | 'me', method = 'GET'): Promise<{ user?: unknown } | undefined> =>
  fetch(`/api/users/${what}`, { method, signal: AbortSignal.timeout(10_000) })
    .then((response) => (response.ok ? response.json() : undefined))
    .catch(() => undefined)

const forget = () => sessionStorage.removeItem(KEY)

/**
 * Around the whole admin (admin.components.providers in src/payload.config.ts): finishes a Log out
 * that the server didn't answer, as can happen for a moment while a new version of the site takes
 * over. Payload says "You have been logged out successfully" whatever the answer was, and goes to
 * the sign-in page, which sends anyone still signed in back to the admin. So an admin page that
 * comes after Log out, without the sign-in form in between, means it didn't work: this asks again
 * until it does, and says so if it can't.
 */
export function FinishSignOut({ children }: { children?: React.ReactNode }) {
  const pathname = usePathname()
  const { fetchFullUser } = useAuth()
  const [finishing, setFinishing] = useState(false)

  useEffect(() => {
    if (pathname === '/admin/logout') return sessionStorage.setItem(KEY, String(Date.now()))
    // Either the form comes, and SignedOut below forgets the Log out, or an admin page does
    if (pathname === '/admin/login') return
    const giveUpAt = Number(sessionStorage.getItem(KEY)) + KEEP_TRYING_MS
    if (SIGNED_OUT_PAGE.test(pathname) || giveUpAt < Date.now()) return forget()

    let stopped = false
    const finish = async () => {
      setFinishing(true)
      while (!stopped && Date.now() < giveUpAt) {
        // With nobody signed in there's no one to log out: the first request got there after all
        const loggedOut = (await ask('logout', 'POST')) || (await ask('me'))?.user === null
        if (stopped) return
        if (loggedOut) return window.location.replace('/admin/login')
        await new Promise((resolve) => setTimeout(resolve, PAUSE_MS))
      }
      if (stopped) return
      forget()
      // Payload let go of who is signed in when Log out was chosen
      await fetchFullUser()
      setFinishing(false)
      toast.error(STILL_SIGNED_IN, { duration: Infinity })
    }
    void finish()
    return () => {
      // Payload may go on to the sign-in page meanwhile
      stopped = true
      setFinishing(false)
    }
  }, [pathname, fetchFullUser])

  return finishing ? (
    <LoadingOverlay animationDuration="0ms" loadingText="Logging out..." />
  ) : (
    children
  )
}

/** With the sign-in form, which the server shows only to someone signed out: Log out worked */
export function SignedOut() {
  useEffect(forget, [])
  return null
}
