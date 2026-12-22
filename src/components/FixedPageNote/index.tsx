'use client'
import React from 'react'

/**
 * What the three-dot menu of a fixed page (Home, About, Sermons, Resources, Contact) shows where
 * Unpublish would be (pageGlobalBase): unpublishing one would only put the starting words and
 * photos back on the website. It can be focused, so opening the menu from the keyboard reads it.
 */
export function FixedPageNote() {
  return (
    <p style={{ margin: 0, maxWidth: '16rem', padding: '0 calc(var(--base) * 0.5)' }} tabIndex={0}>
      This page is always on the website. To go back to an older version, open Versions and restore
      one marked Previously Published.
    </p>
  )
}
