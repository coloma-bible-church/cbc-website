import React from 'react'

import { SITE_NAME } from '@/utilities/siteName'
import { LOGO_HEIGHT, LOGO_WIDTH, logoSrc } from '@/components/Logo/Logo'

import './index.scss'

/**
 * The church's logo on the admin's sign-in page, where Payload would show its own: navy, or white
 * when the admin is in its dark theme.
 */
export const AdminLogo: React.FC = () => (
  <span className="cbc-admin-logo">
    {/* eslint-disable-next-line @next/next/no-img-element -- an SVG */}
    <img
      alt={SITE_NAME}
      className="cbc-admin-logo__navy"
      height={LOGO_HEIGHT}
      src={logoSrc('navy')}
      width={LOGO_WIDTH}
    />
    {/* eslint-disable-next-line @next/next/no-img-element -- an SVG */}
    <img
      alt=""
      className="cbc-admin-logo__white"
      height={LOGO_HEIGHT}
      src={logoSrc('white')}
      width={LOGO_WIDTH}
    />
  </span>
)

/** The church's mark in the admin's menu and page trail, where Payload would show its own */
export const AdminIcon: React.FC = () => (
  // eslint-disable-next-line @next/next/no-img-element -- an SVG
  <img alt={SITE_NAME} className="cbc-admin-icon" height={18} src="/favicon.svg" width={18} />
)
