import type { Payload, TypedUser } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import { canEdit, hasRole, type Slug } from '@/access/roles'

import './index.scss'

const baseClass = 'dashboard-shortcuts'

// Each with what it changes, so a person sees only those their roles allow. Each names what it
// opens as the admin's menu does, capitals and all ("Change the Home page", "in Pages"), unless its
// words name that kind of item ("Add a hymn" opens Hymns)
export const SHORTCUTS: [label: string, path: `/${string}`, changes: Slug][] = [
  ['Add a sermon', '/collections/sermons/create', 'sermons'],
  // The weekly snapshot saves them, so most visits are to check one, or to replace or add a PDF
  ['Check or fix a bulletin', '/collections/bulletins', 'bulletins'],
  ['Change the Home page', '/globals/home-page', 'home-page'],
  ['Change the About page', '/globals/about-page', 'about-page'],
  ['Change the Sermons page', '/globals/sermons-page', 'sermons-page'],
  ['Change the Resources page', '/globals/resources-page', 'resources-page'],
  ['Change the Contact page', '/globals/contact-page', 'contact-page'],
  ['Add or change another page in Pages, such as Missions', '/collections/pages', 'pages'],
  ['Add a photo or PDF to Media', '/collections/media/create', 'media'],
  ['Read the messages sent from the Contact page', '/collections/messages', 'messages'],
  ['Add a hymn', '/collections/hymns/create', 'hymns'],
  // Posted from the form above the list
  ['Post an announcement to GroupMe', '/collections/groupme-posts', 'groupme-posts'],
  [
    'Change the service times, address, phone number or email in Site settings',
    '/globals/site-settings',
    'site-settings',
  ],
  [
    'Change the links at the top and bottom of the website in Menu links',
    '/globals/header',
    'header',
  ],
]

/**
 * On the dashboard, in place of the template's welcome: the things this person comes here to do,
 * as their roles allow. Someone who can only read (a Reviewer) is told so instead.
 */
export function DashboardShortcuts({
  payload,
  user,
}: {
  payload: Payload
  user?: TypedUser | null
}) {
  if (!hasRole(user)) return null
  const adminRoute = payload.config.routes.admin
  const shortcuts = SHORTCUTS.filter(([, , changes]) => canEdit(user, changes))

  return (
    <section className={baseClass}>
      <h3 className={`${baseClass}__heading`}>Common tasks</h3>
      {!shortcuts.length && (
        <p className={`${baseClass}__read-only`}>
          You can read everything in the menu, drafts included, but not change it. To see a draft as
          the website would show it, open it and choose Live Preview, or Preview for a sermon.
        </p>
      )}
      <ul className={`${baseClass}__list`}>
        {shortcuts.map(([label, path]) => (
          <li key={path}>
            <a href={formatAdminURL({ adminRoute, path })}>{label}</a>
          </li>
        ))}
        <li>
          <a href="/" rel="noopener noreferrer" target="_blank">
            See the website
          </a>{' '}
          (opens in a new tab)
        </li>
      </ul>
    </section>
  )
}
