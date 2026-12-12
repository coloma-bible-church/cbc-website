/**
 * Utility functions for UI components automatically added by ShadCN and used in a few of our frontend components and blocks.
 *
 * Other functions may be exported from here in the future or by installing other shadcn components.
 */

import { type ClassValue, clsx } from 'clsx'
import { extendTailwindMerge } from 'tailwind-merge'

// The design's own text sizes (globals.css). Without them, tailwind-merge would take text-button
// for a color and drop the text color next to it.
const twMerge = extendTailwindMerge({
  extend: {
    // The design's own spacing values: min-h-hero, pt-header, py-section
    theme: { spacing: ['hero', 'header', 'section'] },
    classGroups: {
      'font-size': [
        {
          text: ['display', 'h1', 'h2', 'h3', 'lead', 'body', 'body-sm', 'nav', 'footer', 'button'],
        },
      ],
    },
  },
})

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs))
}
