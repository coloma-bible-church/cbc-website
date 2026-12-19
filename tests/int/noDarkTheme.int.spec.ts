// @vitest-environment node
import tailwind from '@tailwindcss/postcss'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import postcss from 'postcss'
import { describe, expect, it } from 'vitest'

// Every .ts and .tsx file under a folder, and its folders'
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.tsx?$/.test(entry.name) ? [file] : []
  })
}

// A Tailwind class with the dark variant, as a component copied from shadcn/ui brings
const DARK_CLASS = /(?<![\w-])dark:[\w[!-]/

describe('the site', () => {
  it('has no dark-theme classes, which Tailwind would apply whenever the visitor’s device is set to dark', () => {
    // The site has one light theme. Without a dark variant of its own in globals.css, Tailwind's
    // follows the device's setting (prefers-color-scheme), so a dark: class, such as a component
    // copied from shadcn/ui brings, would change the page for some visitors only
    const root = process.cwd()
    const found = sources(path.join(root, 'src')).filter((file) =>
      DARK_CLASS.test(readFileSync(file, 'utf8')),
    )
    expect(found.map((file) => path.relative(root, file).split(path.sep).join('/'))).toEqual([])
  })

  it('ships no CSS for a device set to dark', async () => {
    // Tailwind makes a rule for a class it finds in any file it reads, not just src: in a test, a
    // script or a note, even in a comment. This builds the stylesheet the way the site does
    // (postcss.config.js) and lists the selectors of any rule only a dark device gets. Windows' high
    // contrast mode (forced-colors) is the exception: its theme sets the colors, light or dark, and
    // the logo is drawn to show on it
    const root = process.cwd()
    const file = path.join(root, 'src/app/(frontend)/globals.css')
    const { root: css } = await postcss([tailwind({ base: root })]).process(
      readFileSync(file, 'utf8'),
      { from: file },
    )
    const dark: string[] = []
    css.walkAtRules('media', (media) => {
      if (
        /prefers-color-scheme:\s*dark/.test(media.params) &&
        !/forced-colors:\s*active/.test(media.params)
      ) {
        media.walkRules((rule) => {
          dark.push(rule.selector)
        })
      }
    })
    expect(dark).toEqual([])
  }, 30_000)
})
