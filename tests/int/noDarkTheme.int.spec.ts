import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

// Every .ts and .tsx file under a folder, and its folders'
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name)
    if (entry.isDirectory()) return sources(file)
    return /\.tsx?$/.test(entry.name) ? [file] : []
  })
}

// A Tailwind class for a dark theme, such as dark:bg-black or dark:prose-invert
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
})
