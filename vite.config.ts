import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

export default defineConfig({
  // Relative asset URLs work both on a root/subpath static host and inside
  // the Tauri custom protocol. The app has no client-side URL router.
  base: './',
  plugins: [react()],
  server: {
    fs: {
      // Private source material sits under the repository root. The dev server
      // must never be able to serve it, even on localhost.
      deny: [
        '.env',
        '.env.*',
        '*.{crt,pem}',
        '**/.git/**',
        '**/private/**',
        '**/*.private.*',
      ],
    },
  },
  test: {
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.test.{ts,tsx}'],
    css: true,
    restoreMocks: true,
  },
})
