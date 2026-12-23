import nextCoreWebVitals from 'eslint-config-next/core-web-vitals'
import nextTypescript from 'eslint-config-next/typescript'

// eslint-config-next 16 ships native flat configs, so they're spread directly
// (wrapping them in FlatCompat crashes with "Converting circular structure to JSON")
const eslintConfig = [
  ...nextCoreWebVitals,
  ...nextTypescript,
  {
    rules: {
      '@typescript-eslint/ban-ts-comment': 'warn',
      '@typescript-eslint/no-empty-object-type': 'warn',
      '@typescript-eslint/no-explicit-any': 'warn',
      '@typescript-eslint/no-unused-vars': [
        'warn',
        {
          vars: 'all',
          args: 'after-used',
          ignoreRestSiblings: false,
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_',
          destructuredArrayIgnorePattern: '^_',
          caughtErrorsIgnorePattern: '^(_|ignore)',
        },
      ],
      // Links don't prefetch: each prefetch is a render on the server, and made no click faster
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'next/link',
              message:
                "Import Link from '@/components/Link', which doesn't prefetch (see why there).",
            },
          ],
        },
      ],
    },
  },
  {
    // Payload writes these, with every parameter a migration could use, used or not
    files: ['src/migrations/**'],
    rules: { '@typescript-eslint/no-unused-vars': 'off' },
  },
  {
    // The one place that uses next/link itself
    files: ['src/components/Link/index.tsx'],
    rules: { 'no-restricted-imports': 'off' },
  },
  {
    ignores: [
      '.next/',
      // FFmpeg for the browser, put there by scripts/copy-browser-ffmpeg.mjs
      'public/ffmpeg/',
      'src/payload-types.ts',
      'src/payload-generated-schema.ts',
    ],
  },
]

export default eslintConfig
