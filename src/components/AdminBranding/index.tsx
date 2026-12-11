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

/**
 * The church's mark (the cross and Bible, without the lettering) in the admin's menu and page
 * trail, where Payload would show its own: navy, or white in the admin's dark theme.
 */
export const AdminIcon: React.FC = () => (
  <span className="cbc-admin-icon">
    {/* eslint-disable-next-line @next/next/no-img-element -- an SVG */}
    <img
      alt={SITE_NAME}
      className="cbc-admin-icon__navy"
      height={18}
      src="/logo/cbc-mark-navy.svg"
      width={18}
    />
    {/* eslint-disable-next-line @next/next/no-img-element -- an SVG */}
    <img
      alt=""
      className="cbc-admin-icon__white"
      height={18}
      src="/logo/cbc-mark-white.svg"
      width={18}
    />
  </span>
)
