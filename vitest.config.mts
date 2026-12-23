import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import tsconfigPaths from 'vite-tsconfig-paths'

export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: 'jsdom',
    setupFiles: ['./vitest.setup.ts'],
    include: ['tests/int/**/*.int.spec.ts'],
    // Far longer than a test or its setup takes, so that a busy computer doesn't fail them: the
    // defaults are 5 and 10 seconds, and starting Payload alone can take longer
    testTimeout: 60_000,
    hookTimeout: 180_000,
  },
})
