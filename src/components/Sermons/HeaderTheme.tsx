'use client'
import { useHeaderTheme } from '@/providers/HeaderTheme'
import { themeIsValid } from '@/providers/Theme/types'
import { useEffect } from 'react'

/**
 * Sermon pages have no image behind the header, so it takes the site's own theme. Otherwise the
 * dark header a post's hero image needs would stay after navigating here.
 */
export function HeaderTheme() {
  const { setHeaderTheme } = useHeaderTheme()

  useEffect(() => {
    const theme = document.documentElement.getAttribute('data-theme')
    setHeaderTheme(themeIsValid(theme) ? theme : 'light')
  }, [setHeaderTheme])

  return null
}
