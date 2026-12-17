import type { Payload } from 'payload'
import { formatAdminURL } from 'payload/shared'
import React from 'react'

import './index.scss'

const baseClass = 'dashboard-shortcuts'

/** On the dashboard, in place of the template's welcome: the things editors come here to do */
export function DashboardShortcuts({ payload }: { payload: Payload }) {
  const adminRoute = payload.config.routes.admin
  const shortcuts: [label: string, path: `/${string}`][] = [
    ['Add a sermon', '/collections/sermons/create'],
    ['Upload a bulletin', '/collections/bulletins'],
    ['Change the home page', '/globals/home-page'],
    ['Change the About page', '/globals/about-page'],
    ['Change the Resources page', '/globals/resources-page'],
    ['Change the Contact page', '/globals/contact-page'],
    ['Add or change another page, such as Missions', '/collections/pages'],
    ['Read the messages sent from the Contact page', '/collections/messages'],
    ['Add a hymn', '/collections/hymns/create'],
    [
      'Change the service times, address, phone number or email (the About page has its own copy of the times)',
      '/globals/site-settings',
    ],
    ['Change the menu at the top of the website', '/globals/header'],
    ['Change the links at the bottom of the website', '/globals/footer'],
  ]

  return (
    <section className={baseClass}>
      <h3 className={`${baseClass}__heading`}>Common tasks</h3>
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
